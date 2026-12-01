import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
	createSession,
	deleteSession,
	expect,
	test,
	waitForSessionStatus,
} from "../../support/helpers/browser/journeys/journey-fixture.js";
import { openSessionPage, submit } from "../../support/helpers/browser/journeys/reliable-agent-turns.fixture.js";

// Minimal valid 1×1 transparent PNG.
const PNG = Buffer.from(
	"89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8CF000000030001000100A7E8B13C0000000049454E44AE426082",
	"hex",
);

type RecordedRequest = { path: string; referer: string | undefined };

async function startImageListener(): Promise<{ server: Server; origin: string; requests: RecordedRequest[] }> {
	const requests: RecordedRequest[] = [];
	const server = createServer((req: IncomingMessage, res) => {
		requests.push({ path: new URL(req.url ?? "/", "http://listener").pathname, referer: req.headers.referer });
		res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" });
		res.end(PNG);
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", resolve);
	});
	const { port } = server.address() as AddressInfo;
	return { server, origin: `http://127.0.0.1:${port}`, requests };
}

/** Settle: once a sentinel image appended AFTER the content has reached the
 * listener, any image the content itself had started would have reached it too. */
async function settleWithSentinel(
	page: import("@playwright/test").Page,
	origin: string,
	requestsFor: (path: string) => RecordedRequest[],
	name: string,
): Promise<void> {
	await page.evaluate((src) => {
		const sentinel = document.createElement("img");
		sentinel.src = src;
		sentinel.setAttribute("data-testid", "remote-image-sentinel");
		document.body.appendChild(sentinel);
	}, `${origin}/${name}.png`);
	await expect.poll(() => requestsFor(`/${name}.png`).length, {
		timeout: 15_000,
		message: "the sentinel image must reach the listener (proves the page could issue requests)",
	}).toBe(1);
	await page.evaluate(() => document.querySelector('[data-testid="remote-image-sentinel"]')?.remove());
}

async function closeListener(server: Server): Promise<void> {
	server.closeAllConnections();
	await new Promise<void>((resolve) => server.close(() => resolve()));
}

test.describe("Journey: remote Markdown image is shown as a link", () => {
	test.setTimeout(120_000);

	test("an assistant message with a remote image makes no request until the operator clicks its link", async ({ page }) => {
		const listener = await startImageListener();
		const probeUrl = `${listener.origin}/probe.png`;
		const requestsFor = (path: string) => listener.requests.filter((request) => request.path === path);
		const sessionId = await createSession();
		let popup: import("@playwright/test").Page | undefined;
		try {
			await waitForSessionStatus(sessionId, "idle");
			await openSessionPage(page, sessionId);

			// The mock agent answers with `![Session local screenshot](<destination>)`.
			await submit(page, `MARKDOWN_LOCAL_IMAGE:${probeUrl}`);
			const assistant = page.locator("assistant-message").filter({ hasText: "Local image follows:" }).last();
			await expect(assistant).toBeVisible({ timeout: 20_000 });
			await waitForSessionStatus(sessionId, "idle");

			// Settle: once a sentinel image appended AFTER the message has reached the
			// listener, any image the message itself had started would have reached it too.
			await page.evaluate((src) => {
				const sentinel = document.createElement("img");
				sentinel.src = src;
				sentinel.setAttribute("data-testid", "remote-image-sentinel");
				document.body.appendChild(sentinel);
			}, `${listener.origin}/sentinel.png`);
			await expect.poll(() => requestsFor("/sentinel.png").length, {
				timeout: 15_000,
				message: "the sentinel image must reach the listener (proves the page could issue requests)",
			}).toBe(1);
			await page.evaluate(() => document.querySelector('[data-testid="remote-image-sentinel"]')?.remove());

			expect(
				requestsFor("/probe.png"),
				"a remote Markdown image must render as a link, not as an <img> the browser loads: the listener received a request without a click",
			).toEqual([]);
			await expect(assistant.locator("img")).toHaveCount(0);
			const probeResources = await page.evaluate((url) =>
				performance.getEntriesByType("resource").filter((entry) => entry.name === url).length, probeUrl);
			expect(probeResources, "the page must not have fetched the remote image").toBe(0);

			const link = assistant.getByRole("link", { name: "Session local screenshot" });
			await expect(link).toBeVisible();
			await expect(link).toHaveAttribute("href", probeUrl);
			await expect(link).toHaveAttribute("target", "_blank");
			await expect(link).toHaveAttribute("rel", "noopener noreferrer");
			expect(requestsFor("/probe.png"), "rendering and locating the link must not fetch it").toEqual([]);

			const popupOpened = page.waitForEvent("popup");
			await link.click();
			popup = await popupOpened;
			await expect(popup).toHaveURL(probeUrl);
			await expect.poll(() => requestsFor("/probe.png").length, {
				timeout: 15_000,
				message: "clicking the link must open the image in a new tab",
			}).toBe(1);
			expect(requestsFor("/probe.png")[0]!.referer, "the link opens with no referrer").toBeUndefined();
		} finally {
			await popup?.close().catch(() => {});
			await deleteSession(sessionId).catch(() => {});
			listener.server.closeAllConnections();
			await new Promise<void>((resolve) => listener.server.close(() => resolve()));
		}
	});

	test("a goal proposal whose spec holds a remote image makes no request while its Preview is shown", async ({ page }) => {
		const listener = await startImageListener();
		const imageUrl = `${listener.origin}/proposal-spec.png`;
		const requestsFor = (path: string) => listener.requests.filter((request) => request.path === path);
		const sessionId = await createSession();
		try {
			await waitForSessionStatus(sessionId, "idle");
			await openSessionPage(page, sessionId);

			// The mock agent calls propose_goal with a spec holding `![p](<imageUrl>)`.
			await submit(page, `GOAL_PROPOSAL_IMG:${imageUrl}`);
			await expect(page.locator("input[placeholder='Goal title']").first()).toHaveValue("Image Spec Goal", { timeout: 20_000 });
			const preview = page.locator("commentable-markdown review-document").filter({ hasText: "End of spec." }).first();
			await expect(preview, "the proposal panel opens with the spec Preview").toBeVisible({ timeout: 20_000 });
			await waitForSessionStatus(sessionId, "idle");

			await settleWithSentinel(page, listener.origin, requestsFor, "proposal-sentinel");

			expect(
				requestsFor("/proposal-spec.png"),
				"a remote Markdown image must render as a link, not as an <img> the browser loads: the proposal Preview made a request without a click",
			).toEqual([]);
			const remoteImages = await page.evaluate((origin) =>
				Array.from(document.querySelectorAll("img")).map((img) => img.getAttribute("src") ?? "").filter((src) => src.startsWith(origin)), listener.origin);
			expect(remoteImages, "a remote Markdown image must render as a link: the page holds a remote <img>").toEqual([]);
			await expect(preview.locator("img"), "a remote Markdown image must render as a link in the proposal Preview").toHaveCount(0);

			const link = preview.getByRole("link", { name: "p", exact: true });
			await expect(link, "a remote Markdown image must render as a link in the proposal Preview").toHaveCount(1);
			await expect(link).toHaveAttribute("href", imageUrl);
			await expect(link).toHaveAttribute("target", "_blank");
			await expect(link).toHaveAttribute("rel", "noopener noreferrer");
			expect(requestsFor("/proposal-spec.png"), "showing the link must not fetch it").toEqual([]);
		} finally {
			await deleteSession(sessionId).catch(() => {});
			await closeListener(listener.server);
		}
	});

	test("an image inside a link makes no request and a click opens the link target, not the image", async ({ page }) => {
		const listener = await startImageListener();
		const imageUrl = `${listener.origin}/badge.png`;
		const targetUrl = `${listener.origin}/target`;
		const requestsFor = (path: string) => listener.requests.filter((request) => request.path === path);
		const sessionId = await createSession();
		let popup: import("@playwright/test").Page | undefined;
		try {
			await waitForSessionStatus(sessionId, "idle");
			await openSessionPage(page, sessionId);

			// The mock agent answers with `[![badge](<imageUrl>)](<targetUrl>)`.
			await submit(page, `MARKDOWN_LINKED_IMAGE:${imageUrl} ${targetUrl}`);
			const assistant = page.locator("assistant-message").filter({ hasText: "Linked image follows:" }).last();
			await expect(assistant).toBeVisible({ timeout: 20_000 });
			await waitForSessionStatus(sessionId, "idle");

			await settleWithSentinel(page, listener.origin, requestsFor, "linked-sentinel");

			expect(
				requestsFor("/badge.png"),
				"a remote Markdown image must render as a link, not as an <img> the browser loads: the linked image was fetched without a click",
			).toEqual([]);
			expect(requestsFor("/target"), "nothing opens the link before the click").toEqual([]);
			await expect(assistant.locator("img")).toHaveCount(0);

			const links = assistant.locator("a");
			await expect(links, "an image inside a link must render as its alt text: the message must hold exactly one link").toHaveCount(1);
			const link = links.first();
			await expect(link, "an image inside a link must render as its alt text: the one link goes to the target").toHaveAttribute("href", targetUrl);
			await expect(link, "an image inside a link must render as its alt text").toHaveText("badge");
			await expect(link).toHaveAttribute("target", "_blank");
			await expect(link).toHaveAttribute("rel", "noopener noreferrer");

			const popupOpened = page.waitForEvent("popup");
			await link.click();
			popup = await popupOpened;
			await expect(popup).toHaveURL(targetUrl);
			await expect.poll(() => requestsFor("/target").length, {
				timeout: 15_000,
				message: "clicking the link must open its target in a new tab",
			}).toBe(1);
			expect(requestsFor("/badge.png"), "an image inside a link must render as its alt text: the image itself is never requested").toEqual([]);
		} finally {
			await popup?.close().catch(() => {});
			await deleteSession(sessionId).catch(() => {});
			await closeListener(listener.server);
		}
	});
});
