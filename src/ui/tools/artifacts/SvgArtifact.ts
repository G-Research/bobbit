import { CopyButton } from "@mariozechner/mini-lit/dist/CopyButton.js";
import { DownloadButton } from "@mariozechner/mini-lit/dist/DownloadButton.js";
import { PreviewCodeToggle } from "@mariozechner/mini-lit/dist/PreviewCodeToggle.js";
import { html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { i18n } from "../../utils/i18n.js";
import { hljs } from "../highlight-core.js";
import { svgPreviewDocument } from "../svg-preview-document.js";
import "./HtmlArtifact.js"; // registers <html-artifact>
import { ArtifactElement } from "./ArtifactElement.js";

@customElement("svg-artifact")
export class SvgArtifact extends ArtifactElement {
	@property() override filename = "";

	private _content = "";
	override get content(): string {
		return this._content;
	}
	override set content(value: string) {
		this._content = value;
		this.requestUpdate();
	}

	@state() private viewMode: "preview" | "code" = "preview";

	protected override createRenderRoot(): HTMLElement | DocumentFragment {
		return this; // light DOM
	}

	private setViewMode(mode: "preview" | "code") {
		this.viewMode = mode;
	}

	public getHeaderButtons() {
		const toggle = new PreviewCodeToggle();
		toggle.mode = this.viewMode;
		toggle.addEventListener("mode-change", (e: Event) => {
			this.setViewMode((e as CustomEvent).detail);
		});

		const copyButton = new CopyButton();
		copyButton.text = this._content;
		copyButton.title = i18n("Copy SVG");
		copyButton.showText = false;

		return html`
			<div class="flex items-center gap-2">
				${toggle}
				${copyButton}
				${DownloadButton({ content: this._content, filename: this.filename, mimeType: "image/svg+xml", title: i18n("Download SVG") })}
			</div>
		`;
	}

	override render() {
		const preview = this.viewMode === "preview";
		return html`
			<div class="h-full flex flex-col">
				<div class="flex-1 overflow-hidden relative">
					<html-artifact class="absolute inset-0" style="display: ${preview ? "block" : "none"}"
						.filename=${this.filename} .content=${svgPreviewDocument(this._content)}></html-artifact>
					<div class="absolute inset-0 overflow-auto" style="display: ${preview ? "none" : "block"}">
						<pre class="m-0 p-4 text-xs"><code class="hljs language-xml">${unsafeHTML(
							hljs.highlight(this._content, { language: "xml", ignoreIllegals: true }).value,
						)}</code></pre>
					</div>
				</div>
			</div>
		`;
	}
}

declare global {
	interface HTMLElementTagNameMap {
		"svg-artifact": SvgArtifact;
	}
}
