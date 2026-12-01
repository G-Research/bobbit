import type { ToolResultMessage } from "@earendil-works/pi-ai";
import { Image } from "lucide";
import type { ToolRenderer, ToolRenderResult } from "../types.js";
import { PREVIEW_INLINE_HEIGHT_LIMITS } from "../../preview-frame-host.js";
import { svgPreviewDocument } from "../svg-preview-document.js";
import { HtmlRenderer } from "./HtmlRenderer.js";

interface SvgWriteParams {
	path: string;
	content: string;
}

/**
 * Renders SVG files written via the `write` tool through the HTML preview:
 * the SVG is placed in a minimal HTML page and shown by HtmlRenderer. The
 * source view shows the SVG as written; the frame starts small and grows to
 * the drawn SVG.
 */
export class SvgRenderer implements ToolRenderer<SvgWriteParams, any> {
	private readonly _html = new HtmlRenderer({
		label: "SVG",
		icon: Image,
		sourceLanguage: "xml",
		toDocument: svgPreviewDocument,
		initialFrameHeight: PREVIEW_INLINE_HEIGHT_LIMITS.min,
	});

	render(params: SvgWriteParams | undefined, result: ToolResultMessage<any> | undefined, isStreaming?: boolean): ToolRenderResult {
		const svg = params?.content || "";
		return this._html.render(
			{ path: params?.path ?? "", content: svg.includes("<svg") ? svg : "" },
			result,
			isStreaming,
		);
	}
}
