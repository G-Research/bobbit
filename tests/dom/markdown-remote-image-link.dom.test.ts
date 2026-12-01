// Renders the REAL <markdown-block> under happy-dom and pins how Markdown image
// destinations are shown: a remote http(s) image is shown as an ordinary link
// (opened on click, never loaded while rendering), while session workspace
// images and inline data: raster images keep rendering as before.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { syncCustomElements } from "../../tests/support/helpers/dom/setup/custom-elements.js";

const REMOTE_AS_LINK = "a remote Markdown image must render as a link, not as an <img> the browser loads";
const LINKED_AS_ALT = "an image inside a link must render as its alt text, so the outer link is the only link";

type RenderedMarkdown = { root: HTMLElement; html: string };

/** Never reports visibility, so a <session-markdown-image> never starts its load. */
class InertIntersectionObserver {
	observe() {}
	unobserve() {}
	disconnect() {}
	takeRecords() { return []; }
}

let fetchCalls: string[] = [];

async function renderMarkdown(markdown: string, sessionId = ""): Promise<RenderedMarkdown> {
	const container = document.getElementById("container")!;
	container.replaceChildren();
	const markdownBlock = document.createElement("markdown-block") as any;
	markdownBlock.content = markdown;
	markdownBlock.sessionId = sessionId;
	container.appendChild(markdownBlock);
	await markdownBlock.updateComplete;
	for (const image of Array.from(markdownBlock.querySelectorAll("session-markdown-image")) as any[]) {
		if (image.updateComplete) await image.updateComplete;
	}
	const root = markdownBlock as HTMLElement;
	return { root, html: root.innerHTML };
}

function onlyLink(rendered: RenderedMarkdown): HTMLAnchorElement {
	const links = Array.from(rendered.root.querySelectorAll("a"));
	expect(links, `${REMOTE_AS_LINK}; rendered: ${rendered.html}`).toHaveLength(1);
	return links[0] as HTMLAnchorElement;
}

function expectNoFetchingMarkup(rendered: RenderedMarkdown): void {
	expect(rendered.html, `${REMOTE_AS_LINK}; rendered: ${rendered.html}`).not.toMatch(/<img/i);
	expect(rendered.root.querySelectorAll("img, picture, source, video, audio, iframe, object, embed, svg, image, link, style, script")).toHaveLength(0);
	expect(rendered.html).not.toMatch(/srcset/i);
	expect(rendered.html).not.toMatch(/\sstyle=/i);
	expect(rendered.html).not.toMatch(/background/i);
}

function expectNoEventHandlerAttributes(root: HTMLElement): void {
	for (const element of Array.from(root.querySelectorAll("*"))) {
		const handlers = element.getAttributeNames().filter((name) => /^on/i.test(name));
		expect(handlers, `<${element.localName}> must not carry event-handler attributes`).toEqual([]);
	}
}

function expectSanitisedLink(link: HTMLAnchorElement, expected: { href: string; text: string; title?: string | null }): void {
	expect(link.getAttribute("href")).toBe(expected.href);
	expect(link.getAttribute("target")).toBe("_blank");
	expect(link.getAttribute("rel")).toBe("noopener noreferrer");
	expect(link.textContent).toBe(expected.text);
	expect(link.getAttribute("title")).toBe(expected.title ?? null);
	expect(link.children, "link text must be plain text").toHaveLength(0);
}

beforeAll(async () => {
	await import("../../src/ui/lazy/safe-markdown-block.js");
	syncCustomElements();
	if (!document.getElementById("container")) {
		const c = document.createElement("div");
		c.id = "container";
		document.body.appendChild(c);
	}
	await customElements.whenDefined("markdown-block");
});

beforeEach(() => {
	fetchCalls = [];
	vi.stubGlobal("IntersectionObserver", InertIntersectionObserver);
	vi.stubGlobal("fetch", vi.fn(async (input: unknown) => {
		fetchCalls.push(String(input instanceof Request ? input.url : input));
		return new Response("", { status: 404 });
	}));
});

afterEach(() => {
	document.getElementById("container")?.replaceChildren();
	vi.unstubAllGlobals();
});

describe("markdown-block remote images are shown as links", () => {
	it("renders an https image as a new-tab link with the alt text and title", async () => {
		const rendered = await renderMarkdown('![shot](https://images.example.test/shot.png "Screenshot title")');
		expectNoFetchingMarkup(rendered);
		expectSanitisedLink(onlyLink(rendered), {
			href: "https://images.example.test/shot.png",
			text: "shot",
			title: "Screenshot title",
		});
		expect(fetchCalls).toEqual([]);
	});

	it("renders an http image as a link", async () => {
		const rendered = await renderMarkdown("before ![plain http](http://images.example.test/a.png) after");
		expectNoFetchingMarkup(rendered);
		expectSanitisedLink(onlyLink(rendered), { href: "http://images.example.test/a.png", text: "plain http" });
		expect(rendered.root.textContent?.replace(/\s+/g, " ").trim()).toBe("before plain http after");
	});

	it("renders a reference-style image as a link", async () => {
		const rendered = await renderMarkdown([
			"![reference alt][pic]",
			"",
			'[pic]: https://images.example.test/ref.png "Ref title"',
		].join("\n"));
		expectNoFetchingMarkup(rendered);
		expectSanitisedLink(onlyLink(rendered), {
			href: "https://images.example.test/ref.png",
			text: "reference alt",
			title: "Ref title",
		});
	});

	it("uses the destination as the link text when the alt text is empty", async () => {
		const rendered = await renderMarkdown("![](https://images.example.test/no-alt.png)");
		expectNoFetchingMarkup(rendered);
		expectSanitisedLink(onlyLink(rendered), {
			href: "https://images.example.test/no-alt.png",
			text: "https://images.example.test/no-alt.png",
		});
	});

	it("keeps quotes and angle brackets in the alt text as plain link text", async () => {
		const alt = 'x" onerror="alert(1)" <b>bold</b> <img src=https://images.example.test/inner.png onerror=alert(2)>';
		const rendered = await renderMarkdown(`![${alt}](https://images.example.test/alt.png)`);
		expectNoFetchingMarkup(rendered);
		expectNoEventHandlerAttributes(rendered.root);
		const link = onlyLink(rendered);
		expect(link.getAttribute("href")).toBe("https://images.example.test/alt.png");
		expect(link.children, "alt text must not become markup").toHaveLength(0);
		expect(link.textContent).toContain('onerror="alert(1)"');
		expect(link.textContent).toContain("<b>bold</b>");
	});

	it("keeps quotes and angle brackets in the title inside the title attribute", async () => {
		const title = 'say "hi" onmouseover=alert(1) <b>x</b>';
		const rendered = await renderMarkdown(`![titled](https://images.example.test/title.png '${title}')`);
		expectNoFetchingMarkup(rendered);
		expectNoEventHandlerAttributes(rendered.root);
		expectSanitisedLink(onlyLink(rendered), {
			href: "https://images.example.test/title.png",
			text: "titled",
			title,
		});
	});

	it("cannot break out of the href with quotes or angle brackets in the destination", async () => {
		const rendered = await renderMarkdown('![dest](https://images.example.test/d.png?q="onerror="alert(1)"><svg/onload=alert(2)>)');
		expectNoFetchingMarkup(rendered);
		expectNoEventHandlerAttributes(rendered.root);
		for (const link of Array.from(rendered.root.querySelectorAll("a"))) {
			expect(link.getAttribute("href") ?? "").toMatch(/^https:\/\/images\.example\.test\/d\.png/);
			expect(link.getAttribute("href") ?? "").not.toMatch(/["<>\s]/);
			expect(link.getAttribute("target")).toBe("_blank");
			expect(link.getAttribute("rel")).toBe("noopener noreferrer");
		}
		expect(rendered.root.querySelectorAll("a").length, REMOTE_AS_LINK).toBeGreaterThanOrEqual(1);
	});
});

describe("markdown-block remote image scheme spellings", () => {
	it("renders an upper-case HTTP image as a link", async () => {
		const rendered = await renderMarkdown("![upper](HTTP://images.example.test/upper.png)");
		expectNoFetchingMarkup(rendered);
		const link = onlyLink(rendered);
		expect(link.getAttribute("href")?.toLowerCase(), REMOTE_AS_LINK).toBe("http://images.example.test/upper.png");
		expect(link.getAttribute("target")).toBe("_blank");
		expect(link.getAttribute("rel")).toBe("noopener noreferrer");
		expect(link.textContent).toBe("upper");
	});

	it("renders an image whose scheme is written with a character reference as a link", async () => {
		const rendered = await renderMarkdown("![entity](http&#58;//images.example.test/entity.png)");
		expectNoFetchingMarkup(rendered);
		const link = onlyLink(rendered);
		const resolved = new URL(link.href || link.getAttribute("href") || "", "http://app.test/");
		expect(resolved.href, REMOTE_AS_LINK).toBe("http://images.example.test/entity.png");
		expect(link.getAttribute("target")).toBe("_blank");
		expect(link.getAttribute("rel")).toBe("noopener noreferrer");
		expect(link.textContent).toBe("entity");
		expect(fetchCalls).toEqual([]);
	});
});

describe("markdown-block image inside a link", () => {
	it("renders a remote image inside a link as the alt text of the one outer link", async () => {
		const rendered = await renderMarkdown("[![badge](https://images.example.test/badge.png)](https://target.example.test/page)");
		expect(rendered.html, `${LINKED_AS_ALT}; rendered: ${rendered.html}`).not.toMatch(/<img/i);
		const links = Array.from(rendered.root.querySelectorAll("a"));
		expect(links, `${LINKED_AS_ALT}; rendered: ${rendered.html}`).toHaveLength(1);
		const link = links[0]!;
		expect(link.querySelector("a"), `${LINKED_AS_ALT}: no nested anchor`).toBeNull();
		expect(link.getAttribute("href"), LINKED_AS_ALT).toBe("https://target.example.test/page");
		expect(link.getAttribute("target")).toBe("_blank");
		expect(link.getAttribute("rel")).toBe("noopener noreferrer");
		expect(link.textContent, LINKED_AS_ALT).toBe("badge");
		expect(link.children, `${LINKED_AS_ALT}: link text must be plain text`).toHaveLength(0);
		expect(rendered.html).not.toContain("images.example.test");
		expect(fetchCalls).toEqual([]);
	});

	it("uses the image destination as the text when a linked remote image has no alt text", async () => {
		const rendered = await renderMarkdown("[![](https://images.example.test/noalt.png)](https://target.example.test/page)");
		expect(rendered.html, `${LINKED_AS_ALT}; rendered: ${rendered.html}`).not.toMatch(/<img/i);
		const links = Array.from(rendered.root.querySelectorAll("a"));
		expect(links, `${LINKED_AS_ALT}; rendered: ${rendered.html}`).toHaveLength(1);
		expect(links[0]!.getAttribute("href"), LINKED_AS_ALT).toBe("https://target.example.test/page");
		expect(links[0]!.textContent, LINKED_AS_ALT).toBe("https://images.example.test/noalt.png");
	});

	it("keeps an inline data: image inside a link as an <img> in that link", async () => {
		const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
		const rendered = await renderMarkdown(`[![d](${dataUrl})](http://target.example.test/t)`);
		const links = Array.from(rendered.root.querySelectorAll("a"));
		expect(links).toHaveLength(1);
		expect(links[0]!.getAttribute("href")).toBe("http://target.example.test/t");
		const images = Array.from(links[0]!.querySelectorAll("img"));
		expect(images).toHaveLength(1);
		expect(images[0]!.getAttribute("src")).toBe(dataUrl);
		expect(images[0]!.getAttribute("alt")).toBe("d");
	});
});

describe("markdown-block workspace and data: images are unchanged", () => {
	it("keeps the workspace image element and the inline data: image while the remote image becomes a link", async () => {
		const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
		const rendered = await renderMarkdown([
			'![workspace shot](.bobbit-qa/shot.png "Workspace title")',
			"",
			`![inline pixel](${dataUrl})`,
			"",
			"![remote shot](https://images.example.test/remote.png)",
		].join("\n"), "session-1");

		// Workspace image: same element and attributes as before the change.
		const workspaceImages = Array.from(rendered.root.querySelectorAll("session-markdown-image"));
		expect(workspaceImages).toHaveLength(1);
		const workspace = workspaceImages[0]!;
		expect(workspace.getAttribute("session-id")).toBe("session-1");
		expect(workspace.getAttribute("image-path")).toBe(".bobbit-qa/shot.png");
		expect(workspace.getAttribute("alt")).toBe("workspace shot");
		expect(workspace.getAttribute("title")).toBe("Workspace title");
		expect(workspace.getAttributeNames().filter((name) => name !== "style").sort())
			.toEqual(["alt", "image-path", "session-id", "title"]);
		expect(workspace.querySelector("img"), "the workspace image must not load while not visible").toBeNull();

		// data: image: still the same inline <img>.
		const dataImages = Array.from(rendered.root.querySelectorAll("img")).filter((img) => img.getAttribute("src")?.startsWith("data:"));
		expect(dataImages).toHaveLength(1);
		expect(dataImages[0]!.getAttribute("src")).toBe(dataUrl);
		expect(dataImages[0]!.getAttribute("alt")).toBe("inline pixel");
		expect(dataImages[0]!.getAttributeNames().sort()).toEqual(["alt", "src"]);

		// Rendering made no request at all.
		expect(fetchCalls).toEqual([]);

		// Remote image: a link, and the data: image is the only <img>.
		const images = Array.from(rendered.root.querySelectorAll("img")).map((img) => img.getAttribute("src"));
		expect(images, `${REMOTE_AS_LINK}; rendered: ${rendered.html}`).toEqual([dataUrl]);
		expectSanitisedLink(onlyLink(rendered), { href: "https://images.example.test/remote.png", text: "remote shot" });
	});
});
