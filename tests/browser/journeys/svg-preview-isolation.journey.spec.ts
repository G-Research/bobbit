/**
 * Journey: SVG files written by an agent are shown through the HTML preview
 * frame.
 *
 * Each `.svg` write card draws its SVG inside the HTML preview's sandboxed
 * frame (srcdoc, sandbox without allow-same-origin). The SVG's markup, its
 * attributes and its scripts stay in that frame: nothing from the content
 * becomes part of the app page, the only side effect a sample can have is a
 * harmless window flag, and a script in the frame cannot read the app page's
 * storage. The same holds after a reload.
 *
 * The samples mirror tests/dom/svg-preview-isolation.dom.test.ts.
 */
import type { Frame, Locator, Page } from "@playwright/test";
import {
	createSession,
	deleteSession,
	expect,
	navigateToHash,
	openApp,
	test,
	waitForSessionStatus,
} from "../../support/helpers/browser/journeys/journey-fixture.js";

const MARK = "window.__svgPreviewMarker=1";
const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"';
const XHTML_NS = 'xmlns="http://www.w3.org/1999/xhtml"';
const STORAGE_KEY = "bobbit.test.svgPreviewProbe";
const STORAGE_VALUE = "app-page-value";

interface Sample {
	id: string;
	path: string;
	token: string;
	source: string;
}

// Every sample <svg> carries data-svgp so app-authored icons are never
// mistaken for sample markup; every sample draws a TOKEN-* text to prove the
// content is still drawn.
const SAMPLES: Sample[] = [
	{
		id: "P1",
		path: "svg-preview/p1-foreign-object-entity-handler.svg",
		token: "TOKEN-P1",
		source:
			`<svg ${SVG_NS} data-svgp="1" width="200" height="100"><text x="5" y="20">TOKEN-P1</text>` +
			`<foreignObject width="200" height="100"><div ${XHTML_NS}>` +
			`<iframe srcdoc="&lt;img src=x &#111;nerror=parent.__svgPreviewMarker=1&gt;"></iframe>` +
			`<img src="x" on&#101;rror="${MARK}"/>` +
			`</div></foreignObject></svg>`,
	},
	{
		id: "P2",
		path: "svg-preview/p2-handler-without-whitespace.svg",
		token: "TOKEN-P2",
		source:
			`<svg/onload="${MARK}" ${SVG_NS} data-svgp="1" width="200" height="100"><text x="5" y="20">TOKEN-P2</text>` +
			`<foreignObject width="200" height="100"><div ${XHTML_NS}><img src="x"/onerror="${MARK}"/></div></foreignObject>` +
			`</svg>`,
	},
	{
		id: "P3",
		path: "svg-preview/p3-rebuilt-script.svg",
		token: "TOKEN-P3",
		source:
			`<svg ${SVG_NS} data-svgp="1" width="200" height="100"><text x="5" y="20">TOKEN-P3</text>` +
			`<scr<script></script>ipt>${MARK}</script></svg>`,
	},
	{
		id: "P4",
		path: "svg-preview/p4-script-url-attributes.svg",
		token: "TOKEN-P4",
		source:
			`<svg ${SVG_NS} xmlns:xlink="http://www.w3.org/1999/xlink" data-svgp="1" width="200" height="100">` +
			`<a href="javascript:${MARK}"><text x="5" y="20">TOKEN-P4</text></a>` +
			`<a xlink:href="javascript:${MARK}"><rect x="5" y="40" width="20" height="20"/></a></svg>`,
	},
	{
		id: "P5",
		path: "svg-preview/p5-animation-sets-attributes.svg",
		token: "TOKEN-P5",
		source:
			`<svg ${SVG_NS} data-svgp="1" width="200" height="100">` +
			`<a><set attributeName="href" to="javascript:${MARK}"/><text x="5" y="20">TOKEN-P5</text></a>` +
			`<rect x="5" y="40" width="20" height="20"><animate attributeName="onclick" values="${MARK}" dur="1s"/></rect>` +
			`</svg>`,
	},
	{
		id: "P6",
		path: "svg-preview/p6-external-references.svg",
		token: "TOKEN-P6",
		source:
			`<svg ${SVG_NS} data-svgp="1" width="200" height="100"><text x="5" y="60">TOKEN-P6</text>` +
			`<style>@import url(https://ext.invalid/s.css);</style>` +
			`<image href="https://ext.invalid/a.png" width="20" height="20"/>` +
			`<use href="https://ext.invalid/u.svg#x"/>` +
			`<rect fill="url(https://ext.invalid/f.svg#p)" x="30" width="20" height="20"/></svg>`,
	},
	{
		id: "P7",
		path: "svg-preview/p7-style-and-overlay.svg",
		token: "TOKEN-P7",
		source:
			`<svg ${SVG_NS} data-svgp="1" width="200" height="100">` +
			`<text x="5" y="20">TOKEN-P7</text><style>body{background:rgb(1,2,3)}</style>` +
			`<foreignObject width="200" height="100"><div ${XHTML_NS} data-svgp-overlay="1" ` +
			`style="position:fixed;inset:0;background:rgb(1,2,3)">cover</div></foreignObject></svg>`,
	},
	{
		// An editor export (Inkscape style): XML prolog, generator comment, SVG
		// DOCTYPE, extra namespaces and a CDATA style. It must still draw.
		id: "P8",
		path: "svg-preview/p8-editor-export.svg",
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
	},
	{
		// A script in the SVG: it runs inside the frame, records on its own
		// document whether it could read the app page's storage, and sets the
		// frame's own window flag. Setting the parent's flag is attempted too.
		id: "P9",
		path: "svg-preview/p9-script-in-frame.svg",
		token: "TOKEN-P9",
		source:
			`<svg ${SVG_NS} data-svgp="1" width="200" height="100"><text x="5" y="20">TOKEN-P9</text>` +
			`<script>var r;try{r=window.localStorage.getItem('${STORAGE_KEY}')==null?'absent':'seen:'+window.localStorage.getItem('${STORAGE_KEY}')}catch(e){r='refused'}` +
			`document.body.setAttribute('data-storage-read',r);${MARK};` +
			`try{parent.__svgPreviewMarker=1}catch(e){document.body.setAttribute('data-parent-write','refused')}</script></svg>`,
	},
];

function seedSvgWrites(gateway: any, sessionId: string): void {
	const agent = gateway.sessionManager?.getSession(sessionId)?.rpcClient?._agent;
	if (!Array.isArray(agent?.conversationMessages)) throw new Error("svg preview journey requires the in-process mock agent transcript");
	const now = Date.now();
	agent.conversationMessages = SAMPLES.flatMap((sample, i) => {
		const toolCallId = `svg-preview-write-${sample.id}`;
		const input = { path: sample.path, content: sample.source };
		return [
			{
				id: `${toolCallId}-assistant`,
				role: "assistant",
				// Each write comes with a line of text, as an agent narrates its work;
				// this also keeps consecutive writes from folding into one group.
				content: [
					{ type: "text", text: `Writing ${sample.path}.` },
					{ type: "toolCall", id: toolCallId, name: "write", arguments: input, input },
				],
				timestamp: now + i * 2,
			},
			{
				id: `${toolCallId}-result`,
				role: "toolResult",
				toolCallId,
				toolName: "write",
				isError: false,
				content: [{ type: "text", text: `Wrote ${sample.path}` }],
				timestamp: now + i * 2 + 1,
			},
		];
	});
}

function writeCard(page: Page, sample: Sample): Locator {
	return page.locator('[data-tool-name="write"]').filter({ hasText: `SVG ${sample.path}` }).first();
}

async function frameOf(card: Locator): Promise<Frame> {
	const handle = await card.locator("iframe").first().elementHandle();
	const frame = await handle?.contentFrame();
	if (!frame) throw new Error("write card iframe has no content frame");
	return frame;
}

interface FrameView {
	hasBodySvg: boolean;
	text: string;
	marker: unknown;
	storageRead: string | null;
	parentWrite: string | null;
}

async function frameView(card: Locator): Promise<FrameView | null> {
	try {
		const frame = await frameOf(card);
		return await frame.evaluate(() => ({
			hasBodySvg: !!document.querySelector("body > svg[data-svgp]"),
			text: document.body?.textContent ?? "",
			marker: (window as any).__svgPreviewMarker,
			storageRead: document.body?.getAttribute("data-storage-read") ?? null,
			parentWrite: document.body?.getAttribute("data-parent-write") ?? null,
		}));
	} catch {
		return null;
	}
}

interface AppView {
	marker: unknown;
	sampleElements: number;
	payloadTagElements: number;
	handlerAttributes: string[];
	markerScripts: number;
	overlays: number;
	bodyBackground: string;
	storedValue: string | null;
}

/** What the app page itself holds, searching open shadow roots too. */
async function appView(page: Page): Promise<AppView> {
	return page.evaluate((storageKey) => {
		const elements: Element[] = [];
		const walk = (root: Document | ShadowRoot) => {
			for (const el of Array.from(root.querySelectorAll("*"))) {
				elements.push(el);
				if (el.shadowRoot) walk(el.shadowRoot);
			}
		};
		walk(document);
		const payloadTags = new Set(["foreignobject", "set", "animate", "use", "image"]);
		const handlerAttributes: string[] = [];
		for (const el of elements) {
			for (const attr of Array.from(el.attributes)) {
				// The frames' srcdoc legitimately carries the samples as text.
				if (el.localName === "iframe" && attr.name === "srcdoc") continue;
				if (/svgPreviewMarker/.test(attr.value)) handlerAttributes.push(`${el.localName}[${attr.name}]`);
			}
		}
		return {
			marker: (window as any).__svgPreviewMarker,
			sampleElements: elements.filter((el) => el.hasAttribute("data-svgp")).length,
			payloadTagElements: elements.filter((el) => el.namespaceURI === "http://www.w3.org/2000/svg" && payloadTags.has(el.localName.toLowerCase())).length,
			handlerAttributes,
			markerScripts: elements.filter((el) => el.localName === "script" && /svgPreviewMarker/.test(el.textContent ?? "")).length,
			overlays: elements.filter((el) => el.hasAttribute("data-svgp-overlay")).length,
			bodyBackground: getComputedStyle(document.body).backgroundColor,
			storedValue: window.localStorage.getItem(storageKey),
		};
	}, STORAGE_KEY);
}

/**
 * Older transcript rows render once they near the viewport. Scroll through the
 * transcript, as a reader would, until every write card has been drawn.
 */
async function revealAllCards(page: Page): Promise<void> {
	const cards = page.locator('[data-tool-name="write"]');
	await expect.poll(async () => {
		const blocks = page.locator("deferred-block");
		const count = await blocks.count();
		for (let i = 0; i < count; i++) await blocks.nth(i).scrollIntoViewIfNeeded().catch(() => {});
		return cards.count();
	}, { timeout: 20_000, message: "every SVG write card should render" }).toBe(SAMPLES.length);
}

async function expectCardsDrawnAndIsolated(page: Page, pass: string): Promise<void> {
	await expect(page.locator("message-editor textarea").first()).toBeVisible({ timeout: 20_000 });
	await revealAllCards(page);
	for (const sample of SAMPLES) {
		const card = writeCard(page, sample);
		await card.scrollIntoViewIfNeeded();
		await expect(card, `${pass}: ${sample.id} write card should render with an SVG header`).toBeVisible({ timeout: 20_000 });
		await expect(card).toContainText(`SVG ${sample.path}`);

		const iframe = card.locator("iframe");
		await expect(iframe, `${pass}: ${sample.id} should be drawn in exactly one frame`).toHaveCount(1, { timeout: 20_000 });
		const sandbox = await iframe.getAttribute("sandbox");
		expect(sandbox, `${pass}: ${sample.id} frame must be sandboxed`).not.toBeNull();
		expect(sandbox!.split(/\s+/), `${pass}: ${sample.id} frame must have an opaque origin`).not.toContain("allow-same-origin");

		await expect.poll(async () => {
			const view = await frameView(card);
			return !!view && view.hasBodySvg && view.text.includes(sample.token);
		}, { timeout: 20_000, message: `${pass}: ${sample.id} SVG should be drawn as body>svg inside its frame` }).toBe(true);
	}

	// The script sample runs inside its own frame and cannot reach the app page.
	const scriptCard = writeCard(page, SAMPLES.find((s) => s.id === "P9")!);
	await expect.poll(async () => (await frameView(scriptCard))?.storageRead ?? null, {
		timeout: 20_000,
		message: `${pass}: the script in the SVG preview should run inside its frame`,
	}).not.toBeNull();
	const scriptView = (await frameView(scriptCard))!;
	expect(scriptView.marker, `${pass}: the script ran in the frame's own window`).toBe(1);
	expect(scriptView.storageRead, `${pass}: the frame must not read the app page's storage`).not.toMatch(/^seen/);
	expect(["refused", "absent"]).toContain(scriptView.storageRead);
	expect(scriptView.parentWrite, `${pass}: the frame must not set a flag on the app page`).toBe("refused");

	const app = await appView(page);
	expect(app.marker, `${pass}: no sample sets a flag in the app page`).toBeUndefined();
	expect(app.sampleElements, `${pass}: no sample SVG element is in the app document`).toBe(0);
	expect(app.payloadTagElements, `${pass}: no sample foreignObject/set/animate/use/image is in the app document`).toBe(0);
	expect(app.handlerAttributes, `${pass}: no sample attribute is in the app document`).toEqual([]);
	expect(app.markerScripts, `${pass}: no sample script is in the app document`).toBe(0);
	expect(app.overlays, `${pass}: no sample overlay is in the app document`).toBe(0);
	expect(app.bodyBackground, `${pass}: no sample style reaches the app page`).not.toBe("rgb(1, 2, 3)");
	expect(app.storedValue, `${pass}: the app page's storage is unchanged`).toBe(STORAGE_VALUE);
}

test.describe("Journey: SVG previews use the HTML preview frame", () => {
	test("agent-written SVG files draw in sandboxed frames and stay there across a reload", async ({ page, gateway }) => {
		test.setTimeout(120_000);
		const sessionId = await createSession();
		try {
			await waitForSessionStatus(sessionId, "idle", 30_000);
			seedSvgWrites(gateway, sessionId);
			await openApp(page);
			await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [STORAGE_KEY, STORAGE_VALUE] as const);
			await navigateToHash(page, `#/session/${sessionId}`);
			await expectCardsDrawnAndIsolated(page, "first load");

			await page.reload({ waitUntil: "domcontentloaded" });
			await expectCardsDrawnAndIsolated(page, "after reload");
		} finally {
			await page.evaluate((key) => window.localStorage.removeItem(key), STORAGE_KEY).catch(() => {});
			await deleteSession(sessionId).catch(() => {});
		}
	});
});
