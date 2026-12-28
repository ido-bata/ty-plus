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
import { mkdirSync, writeFileSync } from "node:fs";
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

async function shot(page: Page, name: string): Promise<string | undefined> {
	const file = join(outDir, `${tag}-${name}.png`);
	await page.screenshot({ path: file });
	return file;
}

async function step(
	journey: string,
	name: string,
	action: string,
	expected: string,
	fn: () => Promise<string>,
	screenshotName?: string,
	page?: Page,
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
	if (screenshotName && page) {
		result.screenshot = await shot(page, screenshotName);
	}
	results.push(result);
	console.log(
		`${pass ? "PASS" : "FAIL"} ${journey}/${name}: ${action} -> ${actual}`,
	);
}

const url = (path: string) => new URL(path, baseUrl).href;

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
			? "open menu → click Download"
			: "click header Download CTA",
		"lands on /download",
		async () => {
			if (vp.name === "mobile") {
				await page.locator("[data-menu-button]").click();
				await page.waitForTimeout(200);
			}
			await page
				.getByRole("link", { name: /download/i })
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
			await page
				.getByRole("button", { name: /^search$/i })
				.first()
				.click();
			await page.waitForURL(/[?&]q=work/);
			await page.waitForLoadState("networkidle");
			const u = new URL(page.url());
			if (u.searchParams.get("q") !== "work")
				throw new Error(`url=${page.url()}`);
			const countText = page
				.getByText(/showing|件|ergebnisse/i)
				.first();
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

	await step(
		"J2",
		"catalog-download",
		"inspect entry download button",
		"href resolves to a catalog asset (same-origin relay or API)",
		async () => {
			const links = page
				.locator("main")
				.getByRole("link", { name: /download/i });
			const count = await links.count();
			const hrefs: string[] = [];
			for (let i = 0; i < count; i++) {
				const href = await links.nth(i).getAttribute("href");
				if (href) hrefs.push(href);
			}
			const asset = hrefs.find(
				(h) => h.includes("/assets/") || h.includes("/catalog/v1/"),
			);
			if (!asset) throw new Error(`no asset href in [${hrefs.join(", ")}]`);
			return asset;
		},
	);

	await step(
		"J2",
		"catalog-install-cta",
		"click 'Get ty-plus' install CTA",
		"lands on /download",
		async () => {
			await page
				.getByRole("link", { name: /get ty-plus|install/i })
				.first()
				.click();
			await page.waitForURL(/\/download/);
			await page.waitForLoadState("networkidle");
			const path = new URL(page.url()).pathname;
			if (path !== "/download") throw new Error(`path=${path}`);
			return path;
		},
		p("j2-install"),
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
