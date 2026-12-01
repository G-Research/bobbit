import { beforeAll as __syncBeforeAll } from "vitest";
import { syncCustomElements as __syncCE } from "../../tests/support/helpers/dom/setup/custom-elements.js";
__syncBeforeAll(() => __syncCE());

// A preview frame (SandboxedIframe) can ask the app to open an external URL
// with an "open-external-url" message. Only web links (http and https, in any
// case and with surrounding whitespace, and relative URLs resolving to them)
// are opened; other schemes are not, whatever their case or the whitespace and
// control characters around or inside them. Every link is opened with
// "noopener". Both load modes are covered: srcdoc (the web app) and the
// sandbox URL mode (browser extension, falling back to window.open).
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveWebUrl, type SandboxIframe } from "../../src/ui/components/SandboxedIframe.js";
import "../../src/ui/components/SandboxedIframe.js";

const NOT_OPENED: unknown[] = [
	{ baseVal: "https://example.invalid/svg-object-must-not-cross-host-message-boundary" },
	"javascript:void 0",
	"JavaScript:void 0",
	" javascript:void 0",
	"\tjavascript:void 0",
	"java\nscript:void 0",
	"java\tscript:void 0",
	"\u0001javascript:void 0",
	"data:text/html,x",
	"DATA:text/html,x",
	"vbscript:x",
	"VbScript:x",
	"about:blank",
	"ABOUT:blank",
];
const OPENED = ["x.html", "https://example.invalid/", "HTTPS://example.invalid/", " https://example.invalid/ "];

const PAGE = "<!DOCTYPE html><html><head></head><body>ok</body></html>";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

function mountFrame(sandboxId: string, sandboxUrl?: string): Window {
	const el = document.createElement("sandbox-iframe") as SandboxIframe;
	if (sandboxUrl) el.sandboxUrlProvider = () => sandboxUrl;
	document.body.appendChild(el);
	el.loadContent(sandboxId, PAGE);

	const iframe = el.querySelector("iframe");
	expect(iframe, `external links (${sandboxId}): the preview frame is created`).toBeTruthy();
	if (sandboxUrl) {
		expect(iframe!.getAttribute("src"), `external links (${sandboxId}): the frame loads the sandbox URL`).toBe(sandboxUrl);
	} else {
		expect(iframe!.hasAttribute("srcdoc"), `external links (${sandboxId}): the frame loads from srcdoc`).toBe(true);
	}
	// The handler only accepts messages whose source is this frame's window;
	// a null window would make the check compare null with null.
	expect(iframe!.contentWindow, `external links (${sandboxId}): the preview frame has a window`).not.toBeNull();
	return iframe!.contentWindow as Window;
}

function expectOnlyWebLinksOpened(sandboxId: string, source: Window): void {
	const open = vi.spyOn(window, "open").mockReturnValue(null);
	for (const url of [...NOT_OPENED, ...OPENED]) {
		window.dispatchEvent(
			new MessageEvent("message", {
				source,
				data: { type: "open-external-url", url },
			}),
		);
	}

	const openedUrls = open.mock.calls.map((call) => call[0]);
	for (const url of NOT_OPENED) {
		expect(openedUrls, `external links (${sandboxId}): ${JSON.stringify(url)} is not opened`).not.toContain(url);
	}
	expect(openedUrls, `external links (${sandboxId}): exactly the web links are opened`).toEqual(OPENED);
	for (const call of open.mock.calls) {
		expect(call[1], `external links (${sandboxId}): ${JSON.stringify(call[0])} opens in a new tab`).toBe("_blank");
		expect(call[2], `external links (${sandboxId}): ${JSON.stringify(call[0])} is opened with noopener`).toBe("noopener");
	}
}

describe("preview frame external links", () => {
	it("resolves SVGAnimatedString links before applying the web-only policy", () => {
		const base = "https://bobbit.invalid/session/";
		expect(resolveWebUrl({ baseVal: "https://example.invalid/svg" }, base)).toBe("https://example.invalid/svg");
		expect(resolveWebUrl({ baseVal: "relative.svg" }, base)).toBe("https://bobbit.invalid/session/relative.svg");
		expect(resolveWebUrl("", base)).toBeUndefined();
		expect(resolveWebUrl(" \t\n", base)).toBeUndefined();
		expect(resolveWebUrl({ baseVal: "" }, base)).toBeUndefined();
		expect(resolveWebUrl({ baseVal: " \t\n" }, base)).toBeUndefined();
		expect(resolveWebUrl({ baseVal: "javascript:void 0" }, base)).toBeUndefined();
		expect(resolveWebUrl({ baseVal: 7 }, base)).toBeUndefined();

		const el = document.createElement("sandbox-iframe") as SandboxIframe;
		document.body.appendChild(el);
		el.loadContent("svg-animated-link", '<svg xmlns="http://www.w3.org/2000/svg"><a href="https://example.invalid/">link</a></svg>');
		const srcdoc = el.querySelector("iframe")?.srcdoc ?? "";
		expect(srcdoc).toContain("baseVal");
		expect(srcdoc).not.toContain("link.href.startsWith");
	});

	it("a srcdoc preview frame can open only web links, with noopener", () => {
		const source = mountFrame("external-links-srcdoc");
		expectOnlyWebLinksOpened("external-links-srcdoc", source);
	});

	it("a sandbox-URL preview frame can open only web links, with noopener", () => {
		// No chrome.tabs in this environment, so the handler falls back to window.open.
		expect((globalThis as { chrome?: unknown }).chrome, "external links: no extension API present").toBeUndefined();
		const source = mountFrame("external-links-sandbox-url", "about:blank");
		expectOnlyWebLinksOpened("external-links-sandbox-url", source);
	});
});
