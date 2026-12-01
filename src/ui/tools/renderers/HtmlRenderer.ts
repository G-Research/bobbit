import type { ToolResultMessage } from "@earendil-works/pi-ai";
import { html } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import { AppWindow, type IconNode } from "lucide";
import { renderCollapsibleHeader, renderHeader, getToolState, isSkippedToolResult } from "../renderer-registry.js";
import type { ToolRenderer, ToolRenderResult } from "../types.js";
import { registerPreviewFrame } from "../../preview-frame-host.js";
import { prepareInlineHtml } from "./prepare-inline-html.js";

interface HtmlWriteParams {
	path: string;
	content: string;
}

export interface HtmlRendererOptions {
	/** Header label before the path. Default "HTML". */
	label?: string;
	/** Header icon. Default AppWindow. */
	icon?: IconNode;
	/** Language of the collapsible source view. Default "html". */
	sourceLanguage?: string;
	/** Turns the written content into the page shown in the frame; the source
	 *  view still shows the content as written. Default: the content itself. */
	toDocument?: (content: string) => string;
	/** Frame height in px before the page reports its own. Default 300. */
	initialFrameHeight?: number;
}

/**
 * Renders HTML files written via the `write` tool inline in the chat.
 *
 * Completed tool calls use Lit's declarative `.srcdoc` property binding on
 * the iframe — Lit only updates it if the value actually changes, preventing
 * spurious iframe reloads on parent re-renders.
 *
 * Streaming tool calls replace prepared `srcdoc` via a stable ref callback,
 * with debounced updates (every 1.5s) to avoid flicker.
 */
export class HtmlRenderer implements ToolRenderer<HtmlWriteParams, any> {
	private readonly _label: string;
	private readonly _icon: IconNode;
	private readonly _sourceLanguage: string;
	private readonly _toDocument: (content: string) => string;
	private readonly _initialFrameHeight: number;

	constructor(options: HtmlRendererOptions = {}) {
		this._label = options.label ?? "HTML";
		this._icon = options.icon ?? AppWindow;
		this._sourceLanguage = options.sourceLanguage ?? "html";
		this._toDocument = options.toDocument ?? ((content) => content);
		this._initialFrameHeight = options.initialFrameHeight ?? 300;
	}

	// ── streaming-only state ──
	private _iframe: HTMLIFrameElement | null = null;
	private _debounceTimer: ReturnType<typeof setTimeout> | null = null;
	private _pendingContent: string | null = null;
	private _lastAppliedContent: string | null = null;
	private _iframeReady = false;
	private _streamingContent = "";
	private _streamingFrameCleanup: (() => void) | null = null;

	/** Throttled snapshot of code content for the code-block during streaming.
	 *  Updated at most ~4x/sec so hljs.highlight() doesn't run every frame. */
	private _throttledCode = "";
	private _codeThrottleTimer: ReturnType<typeof setTimeout> | null = null;

	private _writeToIframe(source: string) {
		const iframe = this._iframe;
		if (!iframe || source === this._lastAppliedContent) return;
		const content = this._toDocument(source);
		iframe.srcdoc = prepareInlineHtml(content);
		this._lastAppliedContent = source;
	}

	private readonly _streamingIframeRef = (element: Element | undefined) => {
		if (!element) {
			this._streamingFrameCleanup?.();
			this._streamingFrameCleanup = null;
			this._iframe = null;
			this._iframeReady = false;
			return;
		}
		const iframe = element as HTMLIFrameElement;
		if (iframe === this._iframe) return;

		this._streamingFrameCleanup?.();
		this._iframe = iframe;
		this._iframeReady = false;
		this._lastAppliedContent = null;
		this._streamingFrameCleanup = registerPreviewFrame(iframe, "inline");

		const handler = () => {
			iframe.removeEventListener("load", handler);
			if (this._iframe !== iframe) return;
			this._iframeReady = true;
			this._writeToIframe(this._streamingContent);
		};
		iframe.addEventListener("load", handler);
	};

	private _scheduleUpdate(content: string) {
		this._pendingContent = content;
		if (this._debounceTimer) return;
		this._debounceTimer = setTimeout(() => {
			this._debounceTimer = null;
			if (this._pendingContent && this._pendingContent !== this._lastAppliedContent) {
				this._writeToIframe(this._pendingContent);
				this._pendingContent = null;
			}
		}, 1500);
	}

	/** Throttle the code string for code-block (~4x/sec). */
	private _getThrottledCode(content: string): string {
		if (!this._codeThrottleTimer) {
			this._throttledCode = content;
			this._codeThrottleTimer = setTimeout(() => {
				this._codeThrottleTimer = null;
			}, 250);
		}
		return this._throttledCode;
	}

	/** Reset streaming state so the next tool call starts fresh. */
	private _resetStreamingState() {
		this._streamingFrameCleanup?.();
		this._streamingFrameCleanup = null;
		this._iframe = null;
		this._lastAppliedContent = null;
		this._pendingContent = null;
		this._iframeReady = false;
		this._streamingContent = "";
		this._throttledCode = "";
		if (this._debounceTimer) {
			clearTimeout(this._debounceTimer);
			this._debounceTimer = null;
		}
		if (this._codeThrottleTimer) {
			clearTimeout(this._codeThrottleTimer);
			this._codeThrottleTimer = null;
		}
	}

	render(
		params: HtmlWriteParams | undefined,
		result: ToolResultMessage<any> | undefined,
		isStreaming?: boolean,
	): ToolRenderResult {
		const state = getToolState(result, isStreaming);
		const headerText = params?.path ? `${this._label} ${params.path}` : this._label;

		if (result?.isError) {
			const output = result.content
				?.filter((c: any) => c.type === "text")
				.map((c: any) => c.text)
				.join("\n") || "";
			return {
				content: html`
					<div class="space-y-3">
						${renderHeader(state, this._icon, headerText)}
						<div class="text-sm ${isSkippedToolResult(result) ? 'text-amber-600 dark:text-amber-400' : 'text-destructive'}">${output}</div>
					</div>
				`,
				isCustom: false,
			};
		}

		const htmlContent = params?.content || "";
		const hasHtml = htmlContent.includes("<") && (
			htmlContent.includes("<html") ||
			htmlContent.includes("<body") ||
			htmlContent.includes("<div") ||
			htmlContent.includes("<!DOCTYPE") ||
			htmlContent.includes("<svg")
		);

		if (!hasHtml) {
			return { content: renderHeader(state, this._icon, headerText), isCustom: false };
		}

		const contentRef = createRef<HTMLDivElement>();
		const chevronRef = createRef<HTMLSpanElement>();
		const isComplete = !!result && !result.isError;

		// ── COMPLETED: declarative srcdoc binding ──
		// Lit only updates the .srcdoc property when the value changes,
		// so parent re-renders won't cause iframe reloads.
		if (isComplete) {
			this._resetStreamingState();
			const preparedHtml = prepareInlineHtml(this._toDocument(htmlContent));
			let registeredIframe: HTMLIFrameElement | null = null;
			let unregisterFrame: (() => void) | null = null;
			const completedIframeRef = (element: Element | undefined) => {
				const iframe = element as HTMLIFrameElement | undefined;
				if (iframe === registeredIframe) return;
				unregisterFrame?.();
				registeredIframe = iframe ?? null;
				unregisterFrame = iframe ? registerPreviewFrame(iframe, "inline") : null;
			};

			return {
				content: html`
					<div>
						${renderCollapsibleHeader(state, this._icon, headerText, contentRef, chevronRef, false)}
						<div class="mt-3 rounded-lg border border-border overflow-hidden" style="position: relative;">
							<iframe
								${ref(completedIframeRef)}
								.srcdoc=${preparedHtml}
								sandbox="allow-scripts"
								style="width: 100%; height: ${this._initialFrameHeight}px; border: none; background: var(--background, Canvas);"
								title=${params?.path || "HTML preview"}
							></iframe>
						</div>
						<div ${ref(contentRef)} class="max-h-0 overflow-hidden transition-all duration-300">
							<code-block .code=${htmlContent} language=${this._sourceLanguage}></code-block>
						</div>
					</div>
				`,
				isCustom: false,
			};
		}

		// ── STREAMING: prepared srcdoc replacement with debouncing ──
		this._streamingContent = htmlContent;
		if (this._iframeReady && htmlContent !== this._lastAppliedContent) this._scheduleUpdate(htmlContent);

		return {
			content: html`
				<div>
					${renderCollapsibleHeader(state, this._icon, headerText, contentRef, chevronRef, false)}
					<div class="mt-3 rounded-lg border border-border overflow-hidden" style="position: relative;">
						<iframe
							${ref(this._streamingIframeRef)}
							sandbox="allow-scripts"
							style="width: 100%; height: ${this._initialFrameHeight}px; border: none; background: var(--background, Canvas);"
							title=${params?.path || "HTML preview"}
						></iframe>
						<div style="
							position: absolute; inset: 0; z-index: 10;
							background: color-mix(in oklch, var(--background, Canvas) 20%, transparent);
							display: flex; align-items: center; justify-content: center;
							pointer-events: none;
						">
							<style>
								@keyframes html-renderer-spin {
									to { transform: rotate(360deg); }
								}
							</style>
							<div style="
								width: 20px; height: 20px;
								border: 2px solid color-mix(in oklch, var(--foreground, CanvasText) 15%, transparent);
								border-top-color: color-mix(in oklch, var(--foreground, CanvasText) 60%, transparent);
								border-radius: 50%;
								animation: html-renderer-spin 0.8s linear infinite;
							"></div>
						</div>
					</div>
					<div ${ref(contentRef)} class="max-h-0 overflow-hidden transition-all duration-300">
						<code-block .code=${this._getThrottledCode(htmlContent)} language=${this._sourceLanguage}></code-block>
					</div>
				</div>
			`,
			isCustom: false,
		};
	}
}
