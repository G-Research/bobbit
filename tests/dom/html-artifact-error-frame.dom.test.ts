import { beforeAll as __syncBeforeAll } from "vitest";
import { syncCustomElements as __syncCE } from "../../tests/support/helpers/dom/setup/custom-elements.js";
__syncBeforeAll(() => __syncCE());

// When an HTML artifact fails validation, SandboxedIframe shows the validation
// message in its own frame. That frame must be sandboxed (opaque origin, no
// scripts) and the message must be inserted as text, never as markup.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SandboxIframe } from "../../src/ui/components/SandboxedIframe.js";
import "../../src/ui/components/SandboxedIframe.js";

// A <parsererror> element makes validateHtml() report its textContent. The
// escaped markup inside it decodes to an <img> tag carrying an inert attribute.
const CONTENT_WITH_PARSE_ERROR =
	'<!DOCTYPE html><html><head></head><body><svg xmlns="http://www.w3.org/2000/svg">' +
	'<parsererror>&lt;img src=x data-m="1"&gt;</parsererror></svg></body></html>';

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

describe("HTML artifact validation-error frame", () => {
	it("error frame is sandboxed and shows the message as text", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const el = document.createElement("sandbox-iframe") as SandboxIframe;
		document.body.appendChild(el);
		el.loadContent("error-frame-test", CONTENT_WITH_PARSE_ERROR);

		const frames = el.querySelectorAll("iframe");
		expect(frames.length, "error frame: exactly one iframe is shown").toBe(1);
		const iframe = frames[0];

		expect(iframe.hasAttribute("sandbox"), "error frame: the sandbox attribute is present").toBe(true);
		const tokens = (iframe.getAttribute("sandbox") ?? "").split(/\s+/).filter(Boolean);
		expect(tokens, "error frame: sandbox does not grant allow-same-origin").not.toContain("allow-same-origin");
		expect(tokens, "error frame: sandbox does not grant allow-scripts").not.toContain("allow-scripts");

		const srcdoc = iframe.srcdoc;
		expect(srcdoc, "error frame: the message is shown").toContain("HTML Validation Error");
		expect(srcdoc, "error frame: the message is encoded as text").toContain("&lt;img");
		expect(srcdoc, "error frame: the message holds no live <img markup").not.toContain("<img");

		const doc = new DOMParser().parseFromString(srcdoc, "text/html");
		expect(doc.querySelectorAll("img").length, "error frame: the parsed page holds no <img> element").toBe(0);
		expect(doc.querySelector("[data-m]"), "error frame: no element from the message is created").toBeNull();
		expect(doc.querySelector("pre")?.textContent ?? "", "error frame: the message reads as text").toContain(
			'<img src=x data-m="1">',
		);
	});
});
