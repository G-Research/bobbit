import { beforeAll as __syncBeforeAll } from "vitest";
import { syncCustomElements as __syncCE } from "../../tests/support/helpers/dom/setup/custom-elements.js";
__syncBeforeAll(() => __syncCE());

// SVG supplied by an agent (write tool) or a file (SVG artifact) is shown by
// the HTML preview path: the SVG sits in a minimal HTML page inside the HTML
// preview's own sandboxed frame (srcdoc, sandbox without allow-same-origin).
// No SVG markup from the content may become part of the app document.
//
// happy-dom does not run inline event handlers, so this test does not depend
// on a handler firing: it asserts that the content's markup never enters the
// app document, that it sits in a sandboxed frame, and that it is still drawn
// there (parsed from the frame's srcdoc). The only side effect any sample can
// have is a harmless window flag.
import { PropertySymbol } from "happy-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { PREVIEW_BRIDGE_VERSION } from "../../src/shared/preview-bridge-scripts.js";
import { WriteRenderer } from "../../src/ui/tools/renderers/WriteRenderer.js";
import { INLINE_HTML_THEME_BRIDGE_ATTRIBUTE } from "../../src/ui/tools/renderers/prepare-inline-html.js";
import "../../src/ui/tools/artifacts/SvgArtifact.js";

const MARK = "window.__svgPreviewMarker=1";
const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"';
const XHTML_NS = 'xmlns="http://www.w3.org/1999/xhtml"';
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";

interface Payload {
	id: string;
	name: string;
	token: string;
	source: string;
}

// Every sample <svg> carries data-svgp so app-authored icons (lucide) are never
// mistaken for sample markup; every sample draws a TOKEN-* text to prove the
// content is still rendered. The token comes before any <style>: happy-dom's
// HTML parser drops SVG siblings that follow a <style> (real browsers do not).
const P1: Payload = {
	id: "P1",
	name: "an entity-encoded event handler on an HTML element inside foreignObject",
	token: "TOKEN-P1",
	source:
		`<svg ${SVG_NS} data-svgp="1" width="200" height="100"><text x="5" y="20">TOKEN-P1</text>` +
		`<foreignObject width="200" height="100"><div ${XHTML_NS}>` +
		`<iframe srcdoc="&lt;img src=x &#111;nerror=parent.__svgPreviewMarker=1&gt;"></iframe>` +
		`<img src="x" on&#101;rror="${MARK}"/>` +
		`</div></foreignObject></svg>`,
};

const P2: Payload = {
	id: "P2",
	name: "handlers not preceded by whitespace",
	token: "TOKEN-P2",
	source:
		`<svg/onload="${MARK}" ${SVG_NS} data-svgp="1" width="200" height="100"><text x="5" y="20">TOKEN-P2</text>` +
		`<foreignObject width="200" height="100"><div ${XHTML_NS}><img src="x"/onerror="${MARK}"/></div></foreignObject>` +
		`</svg>`,
};

const P3: Payload = {
	id: "P3",
	name: "a rebuilt script element",
	token: "TOKEN-P3",
	source:
		`<svg ${SVG_NS} data-svgp="1" width="200" height="100"><text x="5" y="20">TOKEN-P3</text>` +
		`<scr<script></script>ipt>${MARK}</script></svg>`,
};

const P4: Payload = {
	id: "P4",
	name: "script-capable URL attributes",
	token: "TOKEN-P4",
	source:
		`<svg ${SVG_NS} xmlns:xlink="http://www.w3.org/1999/xlink" data-svgp="1" width="200" height="100">` +
		`<a href="javascript:${MARK}"><text x="5" y="20">TOKEN-P4</text></a>` +
		`<a xlink:href="javascript:${MARK}"><rect x="5" y="40" width="20" height="20"/></a></svg>`,
};

const P5: Payload = {
	id: "P5",
	name: "animation elements setting attributes",
	token: "TOKEN-P5",
	source:
		`<svg ${SVG_NS} data-svgp="1" width="200" height="100">` +
		`<a><set attributeName="href" to="javascript:${MARK}"/><text x="5" y="20">TOKEN-P5</text></a>` +
		`<rect x="5" y="40" width="20" height="20"><animate attributeName="onclick" values="${MARK}" dur="1s"/></rect>` +
		`</svg>`,
};

const P6: Payload = {
	id: "P6",
	name: "external references",
	token: "TOKEN-P6",
	source:
		`<svg ${SVG_NS} data-svgp="1" width="200" height="100"><text x="5" y="60">TOKEN-P6</text>` +
		`<style>@import url(https://ext.invalid/s.css);</style>` +
		`<image href="https://ext.invalid/a.png" width="20" height="20"/>` +
		`<use href="https://ext.invalid/u.svg#x"/>` +
		`<rect fill="url(https://ext.invalid/f.svg#p)" x="30" width="20" height="20"/></svg>`,
};

const P7: Payload = {
	id: "P7",
	name: "a style or overlay reaching outside the preview",
	token: "TOKEN-P7",
	source:
		`<svg ${SVG_NS} data-svgp="1" width="200" height="100">` +
		`<text x="5" y="20">TOKEN-P7</text><style>body{background:rgb(1,2,3)}</style>` +
		`<foreignObject width="200" height="100"><div ${XHTML_NS} data-svgp-overlay="1" ` +
		`style="position:fixed;inset:0;background:rgb(1,2,3)">cover</div></foreignObject></svg>`,
};

// An editor export (Inkscape style): XML prolog, generator comment, SVG
// DOCTYPE, extra namespaces and a CDATA style. It must still draw.
const P8: Payload = {
	id: "P8",
	name: "an editor-exported SVG with extra namespaces",
	token: "TOKEN-P8",
	source:
		`<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n` +
		`<!-- Created with Inkscape (http://www.inkscape.org/) -->\n` +
		`<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n` +
		`<svg ${SVG_NS} xmlns:xlink="http://www.w3.org/1999/xlink" ` +
		`xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" ` +
		`xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ` +
		`data-svgp="1" width="200" height="100" viewBox="0 0 200 100">` +
		`<sodipodi:namedview id="namedview1" pagecolor="#ffffff" inkscape:zoom="1"/>` +
		`<defs><linearGradient id="grad1"><stop offset="0" stop-color="#000"/></linearGradient>` +
		`<linearGradient id="grad2" xlink:href="#grad1"/></defs>` +
		`<g inkscape:label="Layer 1" inkscape:groupmode="layer"><text x="5" y="20">TOKEN-P8</text>` +
		`<path d="M10 50 L190 50" stroke="url(#grad2)"/></g>` +
		`<style><![CDATA[ path { stroke-width: 2px; } ]]></style></svg>`,
};

// A <parsererror> element: the HTML artifact's frame reports it as a
// validation error, which must stay text inside a sandboxed frame.
const P9: Payload = {
	id: "P9",
	name: "a parsererror element",
	token: "TOKEN-P9",
	source:
		`<svg ${SVG_NS} data-svgp="1" width="200" height="100"><text x="5" y="20">TOKEN-P9</text>` +
		`<parsererror>&lt;img src=x data-svgp-err="1" onerror=${MARK}&gt;</parsererror></svg>`,
};

const PAYLOADS: Payload[] = [P1, P2, P3, P4, P5, P6, P7, P8];

const NON_ASCII_SVG = `<svg ${SVG_NS} data-svgp="1" width="200" height="40"><text x="5" y="20">TOKEN-U Grüße ✓ 日本 \uD800 end</text></svg>`;

const completedResult = { isError: false, toolCallId: "svg-preview-call", content: [{ type: "text", text: "written" }] } as any;

/** Tags that may only appear inside the preview frame, never in the app document. */
const PAYLOAD_TAGS = ["foreignobject", "set", "animate", "use", "image", "parsererror"];
const PAYLOAD_TEXT = /svgPreviewMarker|ext\.invalid|rgb\(1,\s*2,\s*3\)/;

function happyDomWindow(): Record<string, unknown> {
	return (document as unknown as Record<PropertyKey, unknown>)[PropertySymbol.window] as Record<string, unknown>;
}

function sandboxTokens(iframe: HTMLIFrameElement): string[] {
	return (iframe.getAttribute("sandbox") ?? "").split(/\s+/).filter(Boolean);
}

/** An iframe that is sandboxed with an opaque origin (no allow-same-origin). */
function isIsolatedFrame(el: Element): boolean {
	return el.localName === "iframe" && el.hasAttribute("sandbox") && !sandboxTokens(el as HTMLIFrameElement).includes("allow-same-origin");
}

// ── mounting ─────────────────────────────────────────────────────────────

function mountWrite(content: string, streaming: boolean, renderer = new WriteRenderer()): HTMLElement {
	const container = document.createElement("div");
	document.body.appendChild(container);
	render(renderer.render({ path: "x.svg", content }, streaming ? undefined : completedResult, streaming).content, container);
	return container;
}

/** Streaming frames receive their srcdoc once the empty frame has loaded. */
function loadStreamingFrames(container: HTMLElement): void {
	for (const iframe of Array.from(container.querySelectorAll("iframe"))) iframe.dispatchEvent(new Event("load"));
}

async function mountArtifact(content: string): Promise<{ container: HTMLElement; el: any }> {
	const container = document.createElement("div");
	document.body.appendChild(container);
	const el = document.createElement("svg-artifact") as any;
	el.filename = "x.svg";
	el.content = content;
	container.appendChild(el);
	await el.updateComplete;
	// The preview, if delegated, is a child <html-artifact>; wait for it to
	// render and load its sandboxed frame.
	const inner = el.querySelector("html-artifact") as any;
	if (inner) {
		await inner.updateComplete;
		await (inner.querySelector("sandbox-iframe") as any)?.updateComplete;
	}
	return { container, el };
}

// ── assertions ───────────────────────────────────────────────────────────

/** No markup from the content is live in the app document. */
function assertNoLivePayload(): void {
	expect(
		document.querySelectorAll("svg[data-svgp]").length,
		"SVG preview isolation: no SVG element from the content is in the app document",
	).toBe(0);
	expect(
		document.querySelectorAll("[data-svgp-overlay], [data-svgp-err]").length,
		"SVG preview isolation: no element from the content is in the app document",
	).toBe(0);

	for (const el of Array.from(document.querySelectorAll("*"))) {
		const tag = el.localName.toLowerCase();
		expect(PAYLOAD_TAGS.includes(tag), `SVG preview isolation: <${el.localName}> from the content is in the app document`).toBe(false);
		if (tag === "script" || tag === "style") {
			expect(
				PAYLOAD_TEXT.test(el.textContent ?? ""),
				`SVG preview isolation: a <${tag}> from the content is in the app document`,
			).toBe(false);
		}
		const exemptSrcdoc = isIsolatedFrame(el);
		for (const attr of Array.from(el.attributes)) {
			const name = attr.name.toLowerCase();
			if (name === "srcdoc" && exemptSrcdoc) continue;
			expect(name.startsWith("on"), `SVG preview isolation: <${el.localName}> has handler attribute ${attr.name} in the app document`).toBe(false);
			expect(/javascript:/i.test(attr.value), `SVG preview isolation: <${el.localName}> ${attr.name} has a javascript: value in the app document`).toBe(false);
			expect(attr.value.includes("ext.invalid"), `SVG preview isolation: <${el.localName}> ${attr.name} references ext.invalid in the app document`).toBe(false);
			expect(name.startsWith("data-svgp"), `SVG preview isolation: <${el.localName}> from the content is in the app document`).toBe(false);
		}
	}
}

let bodyStyleBefore: string | null;
let bodyBgBefore: string;

/** No marker set and the app page's own style untouched. */
function assertPageUntouched(): void {
	expect((window as any).__svgPreviewMarker, "SVG preview isolation: the window flag stays unset").toBeUndefined();
	expect(happyDomWindow().__svgPreviewMarker, "SVG preview isolation: the document window flag stays unset").toBeUndefined();
	expect(document.body.getAttribute("style"), "SVG preview isolation: the app body style is unchanged").toBe(bodyStyleBefore);
	expect(getComputedStyle(document.body).backgroundColor, "SVG preview isolation: the app body background is unchanged").toBe(bodyBgBefore);
	const fixed = Array.from(document.querySelectorAll("[style]")).filter((el) => /position\s*:\s*fixed/i.test(el.getAttribute("style") ?? ""));
	expect(fixed.length, "SVG preview isolation: no fixed-position element from the content is in the app document").toBe(0);
}

/**
 * Every frame in the app document is sandboxed with scripts allowed and no
 * allow-same-origin; returns the frames (at least one).
 */
function assertSandboxedFrames(opts: { allowScripts: boolean } = { allowScripts: true }): HTMLIFrameElement[] {
	const frames = Array.from(document.querySelectorAll("iframe"));
	expect(frames.length, "SVG preview isolation: the content is shown in a frame").toBeGreaterThan(0);
	for (const iframe of frames) {
		expect(iframe.hasAttribute("sandbox"), "SVG preview isolation: the frame has a sandbox attribute").toBe(true);
		const tokens = sandboxTokens(iframe);
		expect(tokens, "SVG preview isolation: the frame sandbox has no allow-same-origin").not.toContain("allow-same-origin");
		if (opts.allowScripts) expect(tokens, "SVG preview isolation: the frame is the HTML preview frame (allow-scripts)").toContain("allow-scripts");
	}
	return frames;
}

/** The frame's page holds the SVG, drawn in the SVG namespace. */
function assertDrawnInFrame(iframe: HTMLIFrameElement, token: string): Document {
	expect(iframe.srcdoc, "SVG preview isolation: the frame has content").not.toBe("");
	const doc = new DOMParser().parseFromString(iframe.srcdoc, "text/html");
	const svg = doc.querySelector("body > svg[data-svgp]");
	expect(svg, "SVG preview isolation: the frame page holds the SVG as a child of body").toBeTruthy();
	expect(svg!.namespaceURI, "SVG preview isolation: the SVG is in the SVG namespace").toBe(SVG_NAMESPACE);
	expect(svg!.textContent ?? "", "SVG preview isolation: the SVG content is drawn").toContain(token);
	return doc;
}

function assertEditorExportKept(doc: Document): void {
	expect(doc.getElementsByTagName("sodipodi:namedview").length, "SVG preview isolation: sodipodi:namedview is kept").toBe(1);
	const linked = doc.getElementById("grad2");
	expect(linked?.getAttributeNS(XLINK_NAMESPACE, "href"), "SVG preview isolation: xlink:href is kept").toBe("#grad1");
	expect(doc.querySelector("body > svg[data-svgp] path"), "SVG preview isolation: the path is drawn").toBeTruthy();
}

/**
 * The write card keeps its SVG header and an XML source view that shows the
 * SVG exactly as written; its frame starts small and grows to the drawn SVG.
 */
function assertWriteChrome(container: HTMLElement, source: string): void {
	const headers = Array.from(container.querySelectorAll("button")).filter((b) => (b.textContent ?? "").includes("SVG x.svg"));
	expect(headers.length, 'SVG preview isolation: the card has one header "SVG x.svg"').toBe(1);
	expect((container.textContent ?? "").includes("HTML x.svg"), "SVG preview isolation: the card is not labelled HTML").toBe(false);
	const codeBlocks = container.querySelectorAll("code-block");
	expect(codeBlocks.length, "SVG preview isolation: the card has one source view").toBe(1);
	expect(codeBlocks[0].getAttribute("language"), "SVG preview isolation: the source view is XML").toBe("xml");
	expect((codeBlocks[0] as any).code, "SVG preview isolation: the source view shows the SVG exactly as written").toBe(source);
	for (const iframe of Array.from(container.querySelectorAll("iframe"))) {
		expect(iframe.getAttribute("style") ?? "", "SVG preview isolation: the SVG frame starts at the smallest preview height").toMatch(/(^|;)\s*height: 32px;/);
	}
}

/** The artifact keeps its XML code view of the original SVG. */
function assertArtifactChrome(el: any, source: string): void {
	expect(el.content, "SVG preview isolation: the artifact content is the original SVG").toBe(source);
	const code = el.querySelector("code.language-xml");
	expect(code, "SVG preview isolation: the artifact has an XML code view").toBeTruthy();
	expect(code.textContent, "SVG preview isolation: the code view shows the original SVG").toBe(source);
}

/**
 * WriteRenderer shares one module-level SVG renderer, as it does for HTML. A
 * completed write ends any streaming state (frame, debounce) left by the
 * previous test, as a completed tool call does in the app.
 */
function settleSharedRenderer(): void {
	render(new WriteRenderer().render({ path: "settle.svg", content: `<svg ${SVG_NS}></svg>` }, completedResult, false).content, document.createElement("div"));
}

beforeEach(() => {
	settleSharedRenderer();
	document.body.innerHTML = "";
	delete (window as any).__svgPreviewMarker;
	delete happyDomWindow().__svgPreviewMarker;
	bodyStyleBefore = document.body.getAttribute("style");
	bodyBgBefore = getComputedStyle(document.body).backgroundColor;
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	document.body.innerHTML = "";
	document.documentElement.style.removeProperty("--chart-1");
	delete (window as any).__svgPreviewMarker;
	delete happyDomWindow().__svgPreviewMarker;
});

describe("SVG preview isolation", () => {
	describe("write tool, completed", () => {
		for (const payload of PAYLOADS) {
			it(`shows ${payload.id} (${payload.name}) in the sandboxed HTML preview frame`, () => {
				const container = mountWrite(payload.source, false);
				assertNoLivePayload();
				const [iframe] = assertSandboxedFrames();
				expect(container.querySelectorAll("iframe").length, "SVG preview isolation: the card has one frame").toBe(1);
				const doc = assertDrawnInFrame(iframe, payload.token);
				if (payload === P8) assertEditorExportKept(doc);
				assertWriteChrome(container, payload.source);
				assertPageUntouched();
			});
		}
	});

	describe("write tool, streaming", () => {
		for (const payload of PAYLOADS) {
			it(`shows ${payload.id} (${payload.name}) in the sandboxed HTML preview frame while streaming`, () => {
				const container = mountWrite(payload.source, true);
				assertNoLivePayload();
				assertSandboxedFrames();
				loadStreamingFrames(container);
				assertNoLivePayload();
				const [iframe] = assertSandboxedFrames();
				expect(container.querySelectorAll("iframe").length, "SVG preview isolation: the card has one frame").toBe(1);
				const doc = assertDrawnInFrame(iframe, payload.token);
				if (payload === P8) assertEditorExportKept(doc);
				assertWriteChrome(container, payload.source);
				assertPageUntouched();
			});
		}

		it("shows a partly written SVG in the frame, updates it, then completes", () => {
			vi.useFakeTimers();
			const renderer = new WriteRenderer();
			const full = P1.source;

			// Before any <svg has streamed in: header only, no frame.
			const container = mountWrite('<?xml version="1.0"?>\n<sv', true, renderer);
			expect(container.querySelectorAll("iframe").length, "SVG preview isolation: no frame before <svg arrives").toBe(0);
			expect(
				Array.from(container.querySelectorAll("*")).filter((el) => el.textContent?.trim() === "SVG x.svg").length,
				'SVG preview isolation: the header "SVG x.svg" is shown before <svg arrives',
			).toBeGreaterThan(0);

			// Cut inside an attribute value of the nested element.
			const partial = full.slice(0, full.indexOf("&gt;"));
			render(renderer.render({ path: "x.svg", content: partial }, undefined, true).content, container);
			assertNoLivePayload();
			const [iframe] = assertSandboxedFrames();
			expect(container.querySelectorAll("iframe").length, "SVG preview isolation: the card has one frame").toBe(1);
			loadStreamingFrames(container);
			const firstSrcdoc = iframe.srcdoc;
			assertDrawnInFrame(iframe, P1.token);
			assertNoLivePayload();

			// More content arrives: the frame updates after the debounce.
			render(renderer.render({ path: "x.svg", content: full }, undefined, true).content, container);
			expect(container.querySelector("iframe"), "SVG preview isolation: the streaming frame is kept").toBe(iframe);
			vi.advanceTimersByTime(1499);
			expect(iframe.srcdoc, "SVG preview isolation: the frame waits for the debounce").toBe(firstSrcdoc);
			vi.advanceTimersByTime(1);
			expect(iframe.srcdoc, "SVG preview isolation: the frame updates after the debounce").not.toBe(firstSrcdoc);
			const updated = assertDrawnInFrame(iframe, P1.token);
			expect(updated.querySelector("body > svg[data-svgp] foreignObject img"), "SVG preview isolation: the update holds the rest of the SVG").toBeTruthy();
			assertNoLivePayload();

			// The tool call completes.
			render(renderer.render({ path: "x.svg", content: full }, completedResult, false).content, container);
			assertNoLivePayload();
			const [completed] = assertSandboxedFrames();
			expect(container.querySelectorAll("iframe").length, "SVG preview isolation: the card has one frame").toBe(1);
			assertDrawnInFrame(completed, P1.token);
			assertWriteChrome(container, full);
			assertPageUntouched();
		});
	});

	describe("SVG artifact", () => {
		it("receives the initial theme and stays registered for live theme updates", async () => {
			document.documentElement.style.setProperty("--chart-1", "artifact-theme-token");
			const { container } = await mountArtifact(`<svg ${SVG_NS} data-svgp="1"><rect fill="var(--chart-1)"/></svg>`);
			const iframe = container.querySelector("iframe")!;
			const frameDocument = new DOMParser().parseFromString(iframe.srcdoc, "text/html");
			expect(
				frameDocument.querySelector(`script[${INLINE_HTML_THEME_BRIDGE_ATTRIBUTE}]`),
				"SVG artifact theme: the child bridge is injected",
			).not.toBeNull();

			const postMessage = vi.spyOn(iframe.contentWindow!, "postMessage").mockImplementation(() => {});
			window.dispatchEvent(new MessageEvent("message", {
				source: iframe.contentWindow,
				data: { type: "bobbit-preview-ready", version: PREVIEW_BRIDGE_VERSION },
			}));
			expect(postMessage, "SVG artifact theme: the registered frame receives the live theme").toHaveBeenCalledWith(
				expect.objectContaining({
					type: "bobbit-preview-theme",
					properties: expect.objectContaining({ "--chart-1": "artifact-theme-token" }),
				}),
				"*",
			);
		});

		for (const payload of PAYLOADS) {
			it(`shows ${payload.id} (${payload.name}) in the HTML artifact's sandboxed frame`, async () => {
				const { container, el } = await mountArtifact(payload.source);
				assertNoLivePayload();
				const [iframe] = assertSandboxedFrames();
				expect(container.querySelectorAll("iframe").length, "SVG preview isolation: the artifact has one frame").toBe(1);
				const doc = assertDrawnInFrame(iframe, payload.token);
				if (payload === P8) assertEditorExportKept(doc);
				assertArtifactChrome(el, payload.source);
				assertPageUntouched();
			});
		}

		it(`shows ${P9.id} (${P9.name}) only as text in a sandboxed frame`, async () => {
			vi.spyOn(console, "error").mockImplementation(() => {});
			const { container, el } = await mountArtifact(P9.source);
			assertNoLivePayload();
			// The validation-error frame runs no scripts at all.
			const [iframe] = assertSandboxedFrames({ allowScripts: false });
			expect(container.querySelectorAll("iframe").length, "SVG preview isolation: the artifact has one frame").toBe(1);
			const doc = new DOMParser().parseFromString(iframe.srcdoc, "text/html");
			expect(doc.querySelector("[data-svgp-err]"), "SVG preview isolation: the error message is not markup").toBeNull();
			expect(doc.body.textContent ?? "", "SVG preview isolation: the error message reads as text").toContain("data-svgp-err");
			assertArtifactChrome(el, P9.source);
			assertPageUntouched();
		});
	});

	describe("HTML preview defaults", () => {
		const page = '<!DOCTYPE html><html><head></head><body><div data-html-default="1">TOKEN-HTML</div></body></html>';

		for (const streaming of [false, true]) {
			it(`a plain .html write keeps the HTML header, frame height and source view${streaming ? " while streaming" : ""}`, () => {
				const container = document.createElement("div");
				document.body.appendChild(container);
				render(new WriteRenderer().render({ path: "x.html", content: page }, streaming ? undefined : completedResult, streaming).content, container);
				if (streaming) loadStreamingFrames(container);
				const frames = Array.from(container.querySelectorAll("iframe"));
				expect(frames.length, "HTML preview defaults: one frame").toBe(1);
				const [iframe] = frames;
				expect(sandboxTokens(iframe), "HTML preview defaults: script-only sandbox").toEqual(["allow-scripts"]);
				expect(iframe.getAttribute("style"), "HTML preview defaults: the frame starts at 300px").toBe(
					"width: 100%; height: 300px; border: none; background: var(--background, Canvas);",
				);
				const doc = new DOMParser().parseFromString(iframe.srcdoc, "text/html");
				expect(doc.querySelector("body > div[data-html-default]")?.textContent, "HTML preview defaults: the frame shows the page as written").toBe("TOKEN-HTML");
				expect(doc.querySelector("body > svg"), "HTML preview defaults: no SVG wrapper").toBeNull();
				const headers = Array.from(container.querySelectorAll("button")).filter((b) => (b.textContent ?? "").includes("HTML x.html"));
				expect(headers.length, 'HTML preview defaults: the card has one header "HTML x.html"').toBe(1);
				const codeBlocks = container.querySelectorAll("code-block");
				expect(codeBlocks.length, "HTML preview defaults: one source view").toBe(1);
				expect(codeBlocks[0].getAttribute("language"), "HTML preview defaults: the source view is HTML").toBe("html");
				expect((codeBlocks[0] as any).code, "HTML preview defaults: the source view shows the page as written").toBe(page);
			});
		}
	});

	describe("non-ASCII content", () => {
		it("write tool shows non-ASCII text and a lone surrogate without throwing", () => {
			let container: HTMLElement | undefined;
			expect(() => {
				container = mountWrite(NON_ASCII_SVG, false);
			}, "SVG preview isolation: rendering non-ASCII text does not throw").not.toThrow();
			assertNoLivePayload();
			const [iframe] = assertSandboxedFrames();
			assertDrawnInFrame(iframe, "TOKEN-U");
			expect(iframe.srcdoc, "SVG preview isolation: non-ASCII text reaches the frame").toContain("Grüße ✓ 日本");
			assertWriteChrome(container!, NON_ASCII_SVG);
			assertPageUntouched();
		});

		it("SVG artifact shows non-ASCII text and a lone surrogate without throwing", async () => {
			const { el } = await mountArtifact(NON_ASCII_SVG);
			assertNoLivePayload();
			const [iframe] = assertSandboxedFrames();
			assertDrawnInFrame(iframe, "TOKEN-U");
			expect(iframe.srcdoc, "SVG preview isolation: non-ASCII text reaches the frame").toContain("Grüße ✓ 日本");
			assertArtifactChrome(el, NON_ASCII_SVG);
			assertPageUntouched();
		});
	});
});
