/**
 * Records real user-journey operations on the official site.
 *
 * Usage: bun web/scripts/verify-journeys.ts <baseUrl> <outDir> [tag]
 *
 * Unlike capture-screens.ts (direct route visits for visual review), this
 * script drives actual clicks through the primary consumer journeys and
 * records each step — action, expected outcome, observed outcome, and a
 * screenshot at key states — to `journeys.jsonl` next to the images.
 *
 * Journeys (persona: AE video creator, no dev knowledge — #1062):
 *   J1 value → download: home → nav Download → OS asset link → Docs
 *   J2 catalog consume: catalog → search → detail → download → install CTA
 *   J3 docs path: docs → installation section link (external guide)
 *   J4 mobile menu: open popover → navigate to Features
 *
 * Every step asserts a real outcome (URL, href, visible text); the summary
 * exits non-zero when any step fails.
 */
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "playwright";

const [baseUrl, outDir, tag = "journey"] = process.argv.slice(2);
if (!baseUrl || !outDir) {
	console.error("usage: verify-journeys.ts <baseUrl> <outDir> [tag]");
	process.exit(1);
}

const git = (args: string): string => {
	try {
		return execSync(`git ${args}`, { encoding: "utf8" }).trim();
	} catch {
		return "";
	}
};

mkdirSync(outDir, { recursive: true });

interface StepResult {
	journey: string;
	step: string;
	action: string;
	expected: string;
	actual: string;
	pass: boolean;
	screenshot?: string;
}

const results: StepResult[] = [];

async function shot(page: Page, name: string): Promise<string> {
	const file = join(outDir, `${tag}-${name}.png`);
	await page.screenshot({ path: file, caret: "initial" });
	return file;
}

async function step(
	journey: string,
	name: string,
	action: string,
	expected: string,
	fn: () => Promise<string>,
	screenshotName: string,
	page: Page,
): Promise<void> {
	let actual = "";
	let pass = false;
	try {
		actual = await fn();
		pass = true;
	} catch (error) {
		actual = `ERROR: ${error instanceof Error ? error.message : error}`;
	}
	const result: StepResult = {
		journey,
		step: name,
		action,
		expected,
		actual,
		pass,
	};
	try {
		if (/^\/catalog\/[^/]+\/?$/.test(new URL(page.url()).pathname)) {
			await waitForFigures(page);
		}
		result.screenshot = await shot(page, screenshotName);
	} catch (error) {
		result.pass = false;
		result.actual += `\nScreenshot ERROR: ${error instanceof Error ? error.message : error}`;
	}
	results.push(result);
	console.log(
		`${result.pass ? "PASS" : "FAIL"} ${journey}/${name}: ${action} -> ${result.actual}`,
	);
}

const url = (path: string) => new URL(path, baseUrl).href;

/** Wait until every catalog figure on the page has actually decoded.
 *  A screenshot must never capture a not-yet-loaded frame, and a figure
 *  whose fetch failed must surface as a verification failure here — the
 *  component swaps it for a muted fallback note. The failure note replaces
 *  the <img> entirely, so an all-failed page would otherwise pass on an
 *  empty img list; check the fallback marker before and after the wait. */
async function waitForFigures(page: Page): Promise<void> {
	const states = await page.evaluate(() =>
		[...document.querySelectorAll("[data-figure-state]")].map((el) =>
			el.getAttribute("data-figure-state"),
		),
	);
	if (states.includes("failed"))
		throw new Error("a catalog figure already fell back to its failure note");
	const decoded = await page.evaluate(async () => {
		let timeout = 0;
		try {
			return await Promise.race([
				Promise.all(
					[...document.querySelectorAll<HTMLImageElement>("figure img")].map(
						async (img) => {
							try {
								await img.decode();
								return img.naturalWidth > 0;
							} catch {
								return false;
							}
						},
					),
				),
				new Promise<boolean[]>((resolve) => {
					timeout = window.setTimeout(() => resolve([false]), 20000);
				}),
			]);
		} finally {
			window.clearTimeout(timeout);
		}
	});
	if (decoded.some((ok) => !ok))
		throw new Error("a catalog figure did not finish decoding");
	const failedAfter = await page.evaluate(
		() => document.querySelectorAll('[data-figure-state="failed"]').length,
	);
	if (failedAfter > 0)
		throw new Error("a catalog figure fell back to its failure note");
}

const browser = await chromium.launch();
const meta = {
	baseUrl,
	outDir,
	tag,
	commitSha: git("rev-parse HEAD") || "unknown",
	sourceTree: {
		dirty: git("status --porcelain").length > 0,
	},
	capturedAt: new Date().toISOString(),
	browser: `chromium ${browser.version()} (playwright)`,
};

for (const vp of [
	{ name: "desktop", width: 1440, height: 900 },
	{ name: "mobile", width: 390, height: 844 },
] as const) {
	const context = await browser.newContext({
		viewport: { width: vp.width, height: vp.height },
		deviceScaleFactor: vp.name === "mobile" ? 2 : 1,
		locale: "en-US",
	});
	const page = await context.newPage();
	const p = (n: string) => `${vp.name}-${n}`;

	// J1 — value → download → docs
	await step(
		"J1",
		"home-load",
		`goto ${url("/")}`,
		"home renders with h1 and primary download action",
		async () => {
			await page.goto(url("/"), { waitUntil: "networkidle" });
			const h1 = await page.locator("h1").first().textContent();
			const cta = page.getByRole("link", { name: /download/i }).first();
			if (!(await cta.isVisible())) throw new Error("download CTA not visible");
			return `h1="${h1?.trim()}"`;
		},
		p("j1-home"),
		page,
	);

	await step(
		"J1",
		"nav-download",
		vp.name === "mobile"
			? "open menu → click AE panel"
			: "click header AE panel",
		"lands on /download",
		async () => {
			if (vp.name === "mobile") {
				await page.locator("[data-menu-button]").click();
				await page.waitForTimeout(200);
			}
			await page
				.getByRole("link", { name: /^AE panel$/i })
				.first()
				.click();
			await page.waitForURL(/\/download/);
			await page.waitForLoadState("networkidle");
			const path = new URL(page.url()).pathname;
			if (path !== "/download") throw new Error(`path=${path}`);
			return path;
		},
		p("j1-download"),
		page,
	);

	await step(
		"J1",
		"os-asset-link",
		"inspect Windows asset button",
		"href points at a GitHub release asset",
		async () => {
			const btn = page
				.getByRole("link", { name: /download for windows/i })
				.first();
			const href = await btn.getAttribute("href");
			if (!href) throw new Error("no href");
			if (!href.includes("github.com") || !href.includes("/releases/"))
				throw new Error(`unexpected href=${href}`);
			return href;
		},
		p("j1-os-asset-link"),
		page,
	);

	await step(
		"J1",
		"nav-docs",
		"click header Docs nav",
		"lands on /docs",
		async () => {
			if (vp.name === "mobile") {
				await page.locator("[data-menu-button]").click();
				await page.waitForTimeout(200);
			}
			await page
				.getByRole("navigation", { name: /primary/i })
				.getByRole("link", { name: /^docs$/i })
				.click();
			await page.waitForURL(/\/docs/);
			await page.waitForLoadState("networkidle");
			const path = new URL(page.url()).pathname;
			if (path !== "/docs") throw new Error(`path=${path}`);
			return path;
		},
		p("j1-docs"),
		page,
	);

	// J2 — catalog consume
	await step(
		"J2",
		"catalog-load",
		`goto ${url("/catalog")}`,
		"catalog lists the official entry (not an error state)",
		async () => {
			await page.goto(url("/catalog"), { waitUntil: "networkidle" });
			const card = page.getByRole("link", { name: /work area/i }).first();
			if (!(await card.isVisible().catch(() => false))) {
				const body = await page.locator("main").textContent();
				throw new Error(
					`catalog entry not found; main="${body?.slice(0, 120)}"`,
				);
			}
			return "work-area card visible";
		},
		p("j2-catalog"),
		page,
	);

	await step(
		"J2",
		"catalog-search",
		"submit search query 'work'",
		"URL gains ?q=work and result count updates",
		async () => {
			await page.getByRole("searchbox").first().fill("work");
			await page.getByRole("searchbox").first().press("Enter");
			await page.waitForURL(/[?&]q=work/);
			await page.waitForLoadState("networkidle");
			const u = new URL(page.url());
			if (u.searchParams.get("q") !== "work")
				throw new Error(`url=${page.url()}`);
			const countText = page.getByText(
				/^(?:1 result|Showing 1[–-]\d+ of \d+)$/,
			);
			await countText.waitFor({ state: "visible" });
			const showing = await countText.textContent();
			if (!showing || !/\d/.test(showing))
				throw new Error(`result count missing: ${JSON.stringify(showing)}`);
			return `q=work ${showing.trim()}`;
		},
		p("j2-search"),
		page,
	);

	await step(
		"J2",
		"catalog-detail",
		"click the work-area card",
		"lands on /catalog/work-area with h1 and files",
		async () => {
			await page
				.getByRole("link", { name: /work area/i })
				.first()
				.click();
			await page.waitForURL(/catalog\/work-area/);
			await page.waitForLoadState("networkidle");
			const path = new URL(page.url()).pathname;
			if (path !== "/catalog/work-area") throw new Error(`path=${path}`);
			await page
				.locator("h1")
				.filter({ hasText: /work area/i })
				.waitFor({ state: "visible" });
			const h1 = await page.locator("h1").first().textContent();
			return `path=${path} h1="${h1?.trim()}"`;
		},
		p("j2-detail"),
		page,
	);

	// The declared values come from the published catalog source itself —
	// the saved file must match name, byte size AND full sha256, not just
	// whatever the page happened to display.
	const declared = JSON.parse(
		readFileSync(
			join(
				import.meta.dirname,
				"../../services/catalog/contents/work-area/entry.json",
			),
			"utf8",
		),
	) as {
		files: { name: string; size: number; sha256: string }[];
	};
	const declaredFile = declared.files.find(
		(f) => f.name === "fit-selection.jsx",
	);
	if (!declaredFile) throw new Error("declared fit-selection.jsx missing");

	let publishedSha = "";
	await step(
		"J2",
		"checksum-visible",
		"expand the Details disclosure on the detail page",
		"published sha256 for fit-selection.jsx is readable",
		async () => {
			await page
				.locator("summary", { hasText: /details|詳細/i })
				.first()
				.click();
			publishedSha = await page.evaluate(() => {
				for (const row of document.querySelectorAll("details div")) {
					const label = row.querySelector("span");
					const code = row.querySelector("code");
					if (
						label?.textContent?.trim() === "fit-selection.jsx" &&
						code?.textContent
					) {
						return code.textContent.trim();
					}
				}
				return "";
			});
			if (!/^[0-9a-f]{64}$/i.test(publishedSha))
				throw new Error(`sha=${publishedSha || "missing"}`);
			if (publishedSha.toLowerCase() !== declaredFile.sha256)
				throw new Error("page sha256 differs from declared catalog value");
			return publishedSha;
		},
		p("j2-checksum"),
		page,
	);

	await step(
		"J2",
		"catalog-download",
		"click the entry download button and save the file",
		"saved fit-selection.jsx matches declared name, size and full sha256",
		async () => {
			const button = page
				.getByRole("button", { name: /download|ダウンロード/i })
				.first();
			const [download] = await Promise.all([
				page.waitForEvent("download", { timeout: 15000 }),
				button.click(),
			]);
			const name = download.suggestedFilename();
			if (name !== "fit-selection.jsx") throw new Error(`filename=${name}`);
			const savePath = join(outDir, `${tag}-saved-${name}`);
			await download.saveAs(savePath);
			const bytes = readFileSync(savePath);
			const actual = createHash("sha256").update(bytes).digest("hex");
			if (bytes.byteLength !== declaredFile.size)
				throw new Error(
					`size mismatch: saved=${bytes.byteLength} declared=${declaredFile.size}`,
				);
			if (actual !== declaredFile.sha256)
				throw new Error(`sha256 mismatch: ${actual}`);
			return `saved ${name} bytes=${bytes.byteLength} sha256=${actual}`;
		},
		p("j2-download"),
		page,
	);

	await step(
		"J2",
		"catalog-download-retry",
		"fail the asset fetch once, then click Retry",
		"error notice appears, Retry recovers to a real download",
		async () => {
			await page.route("**/fit-selection.jsx*", (route) => route.abort());
			const button = page.getByRole("button", { name: /download/i }).first();
			await button.click();
			await page
				.getByRole("alert")
				.filter({ hasText: /download failed|失敗/i })
				.waitFor({ state: "visible", timeout: 10000 });
			await page.unroute("**/fit-selection.jsx*");
			const [download] = await Promise.all([
				page.waitForEvent("download", { timeout: 15000 }),
				page.getByRole("button", { name: /^retry$/i }).click(),
			]);
			if (download.suggestedFilename() !== "fit-selection.jsx")
				throw new Error(`filename=${download.suggestedFilename()}`);
			return "error → retry → downloaded";
		},
		p("j2-download-retry"),
		page,
	);

	await step(
		"J2",
		"catalog-usage-doc",
		"inspect the usage section on the detail page",
		"author usage notes render, before/after figure loads",
		async () => {
			await page
				.getByRole("heading", { name: /how to use|使い方/i })
				.waitFor({ state: "visible", timeout: 10000 });
			// The author's own notes arrive via the usage-doc fetch — wait for
			// real doc text (author-original Japanese), not just the heading.
			await page
				.getByText(/ExtendScript|ワークエリア/)
				.first()
				.waitFor({ state: "visible", timeout: 15000 });
			const img = page.locator('img[src*="before-after"]');
			await img.waitFor({ state: "visible", timeout: 10000 });
			const src = await img.getAttribute("src");
			const loaded = await img
				.evaluate(
					(el) =>
						new Promise<boolean>((resolve) => {
							const image = el as HTMLImageElement;
							const done = (ok: boolean) => resolve(ok);
							setTimeout(() => done(false), 30000);
							if (image.complete) {
								done(image.naturalWidth > 0);
								return;
							}
							image.addEventListener("load", () =>
								done(image.naturalWidth > 0),
							);
							image.addEventListener("error", () => done(false));
						}),
				)
				.catch(() => false);
			if (!loaded) throw new Error(`before/after image did not load: ${src}`);
			return "usage heading + figure ok";
		},
		p("j2-usage"),
		page,
	);

	await step(
		"J2",
		"catalog-no-panel-cta",
		"inspect acquisition area for a script entry",
		"no ty-plus panel CTA is offered for a non-preset work",
		async () => {
			const cta = page.getByRole("link", {
				name: /get ty-plus|ty-plus を入手/i,
			});
			if (await cta.count())
				throw new Error("panel CTA shown for script entry");
			return "no panel CTA";
		},
		p("j2-no-panel-cta"),
		page,
	);

	await step(
		"J2",
		"catalog-share-manual",
		"deny clipboard, click Copy link, open the revealed URL in a fresh context",
		"manual URL field shows the canonical work URL and it lands on the detail page",
		async () => {
			await page.evaluate(() => {
				Object.defineProperty(navigator, "clipboard", {
					configurable: true,
					value: {
						writeText: () =>
							Promise.reject(new DOMException("denied", "NotAllowedError")),
					},
				});
			});
			await page
				.getByRole("button", { name: /copy link|リンクをコピー/i })
				.click();
			const field = page.getByRole("textbox", {
				name: /share|共有/i,
			});
			await field.waitFor({ state: "visible", timeout: 5000 });
			const shareUrl = await field.inputValue();
			const u = new URL(shareUrl);
			if (u.pathname !== "/catalog/work-area" || u.search)
				throw new Error(`share url=${shareUrl}`);
			// Cross-session landing: a fresh context with no shared state.
			const ctx2 = await browser.newContext({
				viewport: { width: 1280, height: 800 },
				locale: "en-US",
			});
			const p2 = await ctx2.newPage();
			await p2.goto(shareUrl, { waitUntil: "networkidle" });
			await p2
				.locator("h1")
				.filter({ hasText: /work area/i })
				.waitFor({ state: "visible" });
			await ctx2.close();
			return shareUrl;
		},
		p("j2-share"),
		page,
	);

	await step(
		"J2",
		"catalog-filter-submit",
		"type a facet value into the tag field and submit",
		"URL gains tag=timeline and the work-area card still lists",
		async () => {
			await page.goto(url("/catalog"), { waitUntil: "networkidle" });
			if (vp.name === "mobile") {
				await page.getByRole("button", { name: /^filters$/i }).click();
			}
			await page.locator('input[name="tag"]').fill("timeline");
			await page
				.locator("#catalog-filter-panel")
				.getByRole("button", { name: /^search$/i })
				.click();
			await page.waitForURL(/[?&]tag=timeline/);
			await page.waitForLoadState("networkidle");
			const card = page.getByRole("link", { name: /work area/i }).first();
			if (!(await card.isVisible().catch(() => false)))
				throw new Error("filtered catalog lost the entry");
			return "tag=timeline card visible";
		},
		p("j2-filter"),
		page,
	);

	await step(
		"J2",
		"catalog-empty",
		"search for a term that matches nothing",
		"empty state renders instead of stale results",
		async () => {
			await page.goto(url("/catalog"), { waitUntil: "networkidle" });
			await page.getByRole("searchbox").first().fill("zzzz-no-such-work");
			await page.getByRole("searchbox").first().press("Enter");
			await page.waitForLoadState("networkidle");
			await page
				.getByText(
					/no matching tools|該当するツールがありません|no hay resultados/i,
				)
				.first()
				.waitFor({ state: "visible", timeout: 10000 });
			return "empty state";
		},
		p("j2-empty"),
		page,
	);

	// J3 — docs → installation guide
	await page.goto(url("/docs"), { waitUntil: "networkidle" });
	await step(
		"J3",
		"docs-install-link",
		"inspect installation guide link",
		"href points at the repository installation doc",
		async () => {
			const link = page.getByRole("link", { name: /installation/i }).first();
			const href = await link.getAttribute("href");
			if (!href?.includes("installation")) throw new Error(`href=${href}`);
			return href;
		},
		p("j3-install-link"),
		page,
	);

	// J4 — mobile menu journey (desktop: inline nav covers it)
	if (vp.name === "mobile") {
		await page.goto(url("/"), { waitUntil: "networkidle" });
		await step(
			"J4",
			"menu-open",
			"click menu button",
			"popover opens with nav links",
			async () => {
				await page.locator("[data-menu-button]").click();
				await page.waitForTimeout(250);
				const open = await page.evaluate(() =>
					document.querySelector("#site-menu")?.matches(":popover-open"),
				);
				if (!open) throw new Error("popover not open");
				return "open";
			},
			p("j4-menu-open"),
			page,
		);
		await step(
			"J4",
			"menu-navigate",
			"click Features in open menu",
			"lands on /features and menu closes",
			async () => {
				await page
					.locator("#site-menu")
					.getByRole("link", { name: /^features$/i })
					.click();
				await page.waitForURL(/\/features/);
				await page.waitForLoadState("networkidle");
				const path = new URL(page.url()).pathname;
				if (path !== "/features") throw new Error(`path=${path}`);
				const open = await page.evaluate(() =>
					document.querySelector("#site-menu")?.matches(":popover-open"),
				);
				if (open) throw new Error("menu still open after navigation");
				return `${path} menu-closed`;
			},
			p("j4-features"),
			page,
		);
	}

	await context.close();
}

// J5 — Japanese locale at phone width: the anonymous flow must render
// real translated UI, not fallback English, at 390 px.
{
	const context = await browser.newContext({
		viewport: { width: 390, height: 844 },
		deviceScaleFactor: 2,
		locale: "ja-JP",
	});
	const page = await context.newPage();
	const p = (n: string) => `ja-${n}`;

	await step(
		"J5",
		"ja-home",
		`goto ${url("/")} with ja-JP locale at 390 px`,
		"home renders in Japanese with no horizontal overflow",
		async () => {
			await page.goto(url("/"), { waitUntil: "networkidle" });
			const h1 = await page.locator("h1").first().textContent();
			if (h1?.trim() !== "映像制作で使える作品を探す")
				throw new Error(`h1="${h1?.trim()}"`);
			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - window.innerWidth,
			);
			if (overflow > 1) throw new Error(`horizontal overflow=${overflow}px`);
			return `h1="${h1?.trim()}" overflow=0`;
		},
		p("home-390"),
		page,
	);

	await step(
		"J5",
		"ja-catalog",
		`goto ${url("/catalog")} with ja-JP locale`,
		"catalog chrome renders in Japanese at 390 px",
		async () => {
			await page.goto(url("/catalog"), { waitUntil: "networkidle" });
			await page
				.getByRole("heading", { level: 1, name: "ツール", exact: true })
				.waitFor({ state: "visible", timeout: 10000 });
			const card = page.getByRole("link", { name: /work area/i }).first();
			if (!(await card.isVisible().catch(() => false)))
				throw new Error("work-area card missing in ja catalog");
			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - innerWidth,
			);
			if (overflow > 0) throw new Error(`ja catalog overflow=${overflow}px`);
			return "ja catalog ok";
		},
		p("catalog-390"),
		page,
	);

	await step(
		"J5",
		"ja-detail",
		"open the work-area detail in ja",
		"usage section and files render in Japanese UI at 390 px",
		async () => {
			await page
				.getByRole("link", { name: /work area/i })
				.first()
				.click();
			await page.waitForURL(/catalog\/work-area/);
			await page.waitForLoadState("networkidle");
			await page
				.getByRole("heading", { name: /使い方/ })
				.waitFor({ state: "visible", timeout: 10000 });
			await page
				.getByRole("button", { name: /ダウンロード|準備中/ })
				.first()
				.waitFor({ state: "visible" });
			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - window.innerWidth,
			);
			if (overflow > 1) throw new Error(`horizontal overflow=${overflow}px`);
			return "ja detail ok, overflow=0";
		},
		p("detail-390"),
		page,
	);

	await step(
		"J5",
		"ja-share-url",
		"copy-deny then read the manual share URL in ja",
		"canonical URL has no search state",
		async () => {
			await page.evaluate(() => {
				Object.defineProperty(navigator, "clipboard", {
					configurable: true,
					value: {
						writeText: () =>
							Promise.reject(new DOMException("denied", "NotAllowedError")),
					},
				});
			});
			await page
				.getByRole("button", { name: /リンクをコピー|コピー/ })
				.first()
				.click();
			const field = page.getByRole("textbox", { name: /共有|Share URL/i });
			await field.waitFor({ state: "visible", timeout: 5000 });
			const shareUrl = await field.inputValue();
			const u = new URL(shareUrl);
			if (u.pathname !== "/catalog/work-area" || u.search)
				throw new Error(`share url=${shareUrl}`);
			return shareUrl;
		},
		p("share-390"),
		page,
	);

	await context.close();
}

// J6 — Japanese detail at 320 px: the narrowest supported phone width must
// still keep the acquisition action reachable without horizontal overflow.
{
	const context = await browser.newContext({
		viewport: { width: 320, height: 700 },
		deviceScaleFactor: 2,
		locale: "ja-JP",
	});
	const page = await context.newPage();

	await step(
		"J6",
		"ja-detail-320",
		`goto ${url("/catalog/work-area")} with ja-JP locale at 320 px`,
		"detail renders in Japanese with download action and no overflow",
		async () => {
			await page.goto(url("/catalog/work-area"), {
				waitUntil: "networkidle",
			});
			await page
				.getByRole("button", { name: /ダウンロード|準備中/ })
				.first()
				.waitFor({ state: "visible", timeout: 10000 });
			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - window.innerWidth,
			);
			if (overflow > 1) throw new Error(`horizontal overflow=${overflow}px`);
			return "ja detail 320px ok, overflow=0";
		},
		"ja-detail-320",
		page,
	);

	await context.close();
}
await browser.close();

const jsonl = results.map((r) => JSON.stringify(r)).join("\n");
writeFileSync(join(outDir, `${tag}-journeys.jsonl`), `${jsonl}\n`);
writeFileSync(
	join(outDir, `${tag}-meta.json`),
	JSON.stringify({ ...meta, steps: results.length }, null, 2),
);

const failed = results.filter((r) => !r.pass);
console.log(
	`\n${results.length - failed.length}/${results.length} steps passed`,
);
if (failed.length > 0) {
	console.error(
		`FAILED:\n${failed.map((f) => `- ${f.journey}/${f.step}: ${f.actual}`).join("\n")}`,
	);
	process.exit(1);
}
