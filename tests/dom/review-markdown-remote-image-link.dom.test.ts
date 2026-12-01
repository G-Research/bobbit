// Pins how the review renderer (renderReviewMarkdownToHtml, used by
// <review-document> and the goal-proposal panel's commentable Preview) shows
// Markdown images: a remote image, however its destination is spelled, is
// shown as an ordinary new-tab link (opened on click, never loaded while
// rendering); an image inside a link is shown as its alt text so the outer
// link is the one that opens; relative and inline data: images are unchanged.
import { afterEach, describe, expect, it } from "vitest";
import { renderReviewMarkdownToHtml } from "../../src/ui/components/review/ReviewDocument.js";

const REMOTE_AS_LINK = "a remote Markdown image must render as a link, not as an <img> the browser loads";
const LINKED_AS_ALT = "an image inside a link must render as its alt text, so the outer link is the only link";

const APP_BASE = "http://app.test/session/";

type Rendered = { root: HTMLElement; html: string };

function render(markdown: string): Rendered {
	const html = renderReviewMarkdownToHtml(markdown);
	const root = document.createElement("div");
	root.innerHTML = html;
	document.body.appendChild(root);
	return { root, html };
}

function expectNoFetchingMarkup(rendered: Rendered, message: string): void {
	expect(rendered.html, `${message}; rendered: ${rendered.html}`).not.toMatch(/<img/i);
	expect(rendered.root.querySelectorAll("img, picture, source, video, audio, iframe, object, embed, svg, image, link, style, script")).toHaveLength(0);
	expect(rendered.html, message).not.toMatch(/srcset/i);
	expect(rendered.html, message).not.toMatch(/\sstyle=/i);
}

function onlyLink(rendered: Rendered, message: string): HTMLAnchorElement {
	const links = Array.from(rendered.root.querySelectorAll("a"));
	expect(links, `${message}; rendered: ${rendered.html}`).toHaveLength(1);
	const link = links[0] as HTMLAnchorElement;
	expect(link.getAttribute("target"), message).toBe("_blank");
	expect(link.getAttribute("rel"), message).toBe("noopener noreferrer");
	expect(link.hasAttribute("href"), message).toBe(true);
	expect(link.children, `${message}: link text must be plain text`).toHaveLength(0);
	return link;
}

function resolvedHref(link: HTMLAnchorElement): string {
	return new URL(link.getAttribute("href") ?? "", APP_BASE).href;
}

afterEach(() => { document.body.innerHTML = ""; });

describe("review renderer shows remote images as links", () => {
	it.each([
		{ form: "http", markdown: "![a](http://h.test/i.png)", resolved: "http://h.test/i.png" },
		{ form: "https", markdown: "![a](https://h.test/i.png)", resolved: "https://h.test/i.png" },
		{ form: "upper-case scheme", markdown: "![a](HTTPS://h.test/i.png)", resolved: "https://h.test/i.png" },
		{ form: "character-reference scheme", markdown: "![a](http&#58;//h.test/i.png)", resolved: "http://h.test/i.png" },
		{ form: "scheme-relative", markdown: "![a](//h.test/i.png)", resolved: "http://h.test/i.png" },
	])("renders a $form image as a new-tab link with the alt text", ({ markdown, resolved }) => {
		const rendered = render(markdown);
		expectNoFetchingMarkup(rendered, REMOTE_AS_LINK);
		const link = onlyLink(rendered, REMOTE_AS_LINK);
		expect(resolvedHref(link), REMOTE_AS_LINK).toBe(resolved);
		expect(link.textContent, REMOTE_AS_LINK).toBe("a");
	});

	it.each([
		{ form: "double-backslash", markdown: String.raw`![a](\\\\h.test/i.png)` },
		{ form: "slash-backslash", markdown: String.raw`![a](/\h.test/i.png)` },
	])("renders a $form image as a new-tab link with the alt text", ({ markdown }) => {
		const rendered = render(markdown);
		expectNoFetchingMarkup(rendered, REMOTE_AS_LINK);
		const link = onlyLink(rendered, REMOTE_AS_LINK);
		expect(link.textContent, REMOTE_AS_LINK).toBe("a");
	});

	it("uses the destination as the link text when the alt text is empty", () => {
		const rendered = render("![](https://h.test/no-alt.png)");
		expectNoFetchingMarkup(rendered, REMOTE_AS_LINK);
		const link = onlyLink(rendered, REMOTE_AS_LINK);
		expect(resolvedHref(link), REMOTE_AS_LINK).toBe("https://h.test/no-alt.png");
		expect(link.textContent, REMOTE_AS_LINK).toBe("https://h.test/no-alt.png");
	});

	it("renders a reference-style remote image as a link", () => {
		const rendered = render("![ref alt][pic]\n\n[pic]: https://h.test/ref.png");
		expectNoFetchingMarkup(rendered, REMOTE_AS_LINK);
		const link = onlyLink(rendered, REMOTE_AS_LINK);
		expect(resolvedHref(link), REMOTE_AS_LINK).toBe("https://h.test/ref.png");
		expect(link.textContent, REMOTE_AS_LINK).toBe("ref alt");
	});

	it("keeps quotes and angle brackets in the alt text as plain link text", () => {
		const rendered = render('![x" onerror="alert(1)" <b>bold</b>](https://h.test/alt.png)');
		expectNoFetchingMarkup(rendered, REMOTE_AS_LINK);
		const link = onlyLink(rendered, REMOTE_AS_LINK);
		for (const element of Array.from(rendered.root.querySelectorAll("*"))) {
			expect(element.getAttributeNames().filter((name) => /^on/i.test(name))).toEqual([]);
		}
		expect(rendered.root.querySelector("b")).toBeNull();
		expect(link.textContent).toContain('onerror="alert(1)"');
	});
});

describe("review renderer shows an image inside a link as its alt text", () => {
	it("renders a linked remote image as the one link to the target", () => {
		const rendered = render("[![badge](https://h.test/badge.png)](https://target.test/page)");
		expectNoFetchingMarkup(rendered, LINKED_AS_ALT);
		const link = onlyLink(rendered, LINKED_AS_ALT);
		expect(link.querySelector("a"), `${LINKED_AS_ALT}: no nested anchor`).toBeNull();
		expect(link.getAttribute("href"), LINKED_AS_ALT).toBe("https://target.test/page");
		expect(link.textContent, LINKED_AS_ALT).toBe("badge");
		expect(rendered.html, LINKED_AS_ALT).not.toContain("h.test");
	});

	it("keeps an inline data: image inside a link as an <img> in that link", () => {
		const rendered = render("[![d](data:image/png;base64,AAAA)](https://target.test/page)");
		expect(rendered.html).toBe('<p><a href="https://target.test/page" target="_blank" rel="noopener noreferrer"><img src="data:image/png;base64,AAAA" alt="d"></a></p>\n');
	});
});

describe("review renderer keeps relative and data: images unchanged", () => {
	it("renders a relative-path image as the same <img> as before", () => {
		expect(renderReviewMarkdownToHtml("![a](shot.png)")).toBe('<p><img src="shot.png" alt="a"></p>\n');
	});

	it("renders an allowed data: image as the same <img> as before", () => {
		expect(renderReviewMarkdownToHtml("![a](data:image/png;base64,AAAA)")).toBe('<p><img src="data:image/png;base64,AAAA" alt="a"></p>\n');
	});

	it("renders an image with another scheme as before", () => {
		expect(renderReviewMarkdownToHtml("![a](ftp://h.test/i.png)")).toBe('<p><img alt="a"></p>\n');
		expect(renderReviewMarkdownToHtml("![a](javascript:alert(1))")).toBe('<p><img alt="a"></p>\n');
	});
});
