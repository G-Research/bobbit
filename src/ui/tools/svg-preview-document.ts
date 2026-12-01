/** A minimal HTML page that holds an SVG, so SVG previews use the HTML preview path. */
export const SVG_PREVIEW_PREFIX =
	'<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
	"html{color:var(--foreground,CanvasText);background:var(--background,Canvas)}" +
	"body{margin:0;padding:8px}" +
	"body>svg{display:block;margin:0 auto}" +
	"body>svg[viewBox]{max-width:100%;max-height:560px;height:auto}" +
	"</style></head><body>\n";

/** The SVG follows the prefix verbatim; nothing is appended. */
export function svgPreviewDocument(svg: string): string {
	return SVG_PREVIEW_PREFIX + svg;
}
