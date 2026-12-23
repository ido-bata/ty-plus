/**
 * Locale-aware string resolution for E2E cases (Issue #628).
 *
 * The live panels render `i18n.t()` output, so English-literal selectors
 * (`button` text "Create", `aria-label="Run preset"`,
 * `placeholder="Enter name..."`) only match an `en` locale. The AE host
 * under test runs `ja`, which made whole case chains fail on selectors
 * that can never match.
 *
 * This module reads the same locale JSON files the bundle ships
 * (`src/management/i18n/locales/<lang>/<ns>.json`) and resolves the keys
 * the cases assert on, so selectors follow the surface's actual locale
 * (`document.documentElement.lang`) instead of assuming English.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import type { E2EContext } from "../../ctx";
import type { LiveSurface } from "../../ui/surfaces";

const LOCALES_DIR = path.resolve(
	import.meta.dir,
	"../../../../../src/management/i18n/locales",
);

const SUPPORTED = new Set([
	"de",
	"en",
	"es",
	"fr",
	"it",
	"ja",
	"ko",
	"pt",
	"ru",
	"zh",
]);

type LocaleTree = Record<string, unknown>;

const nsCache = new Map<string, LocaleTree | null>();

const loadNamespace = async (
	lang: string,
	ns: string,
): Promise<LocaleTree | null> => {
	const key = `${lang}/${ns}`;
	const cached = nsCache.get(key);
	if (cached !== undefined) return cached;
	let tree: LocaleTree | null = null;
	try {
		tree = JSON.parse(
			await readFile(path.join(LOCALES_DIR, lang, `${ns}.json`), "utf8"),
		) as LocaleTree;
	} catch {
		tree = null;
	}
	nsCache.set(key, tree);
	return tree;
};

const walk = (tree: LocaleTree, parts: string[]): unknown => {
	let cur: unknown = tree;
	for (const part of parts) {
		if (cur === null || typeof cur !== "object") return undefined;
		cur = (cur as LocaleTree)[part];
	}
	return cur;
};

/**
 * Resolve `"ns:dotted.key"` (the same shape `i18n.t()` consumes) against
 * the locale files. Returns `null` when the key or locale is unknown —
 * callers treat that as "no localized expectation", never as a match.
 */
export const resolveLocaleKey = async (
	lang: string,
	key: string,
): Promise<string | null> => {
	const sep = key.indexOf(":");
	if (sep <= 0) return null;
	const ns = key.slice(0, sep);
	const rest = key.slice(sep + 1);
	const tree = await loadNamespace(lang, ns);
	if (!tree) return null;
	const value = walk(tree, rest.split("."));
	return typeof value === "string" && value.length > 0 ? value : null;
};

/** Effective UI locale of a live surface, normalized to a shipped locale. */
export const surfaceLang = async (
	ctx: E2EContext,
	surface: LiveSurface,
): Promise<string> => {
	try {
		const raw = String(
			(await ctx.evalJs(surface, `document.documentElement.lang`)) ?? "",
		)
			.trim()
			.toLowerCase();
		const base = raw.split("-")[0] ?? "";
		return SUPPORTED.has(base) ? base : "en";
	} catch {
		return "en";
	}
};

/**
 * Split an i18n template containing `{{name}}` into the literal prefix
 * and suffix around the placeholder, for in-page aria-label matching.
 * Returns `null` for templates without the placeholder.
 */
export const templateAffixes = (
	template: string | null,
): { pre: string; post: string } | null => {
	if (!template?.includes("{{name}}")) return null;
	const [pre = "", post = ""] = template.split("{{name}}");
	return { pre, post };
};

/**
 * Resolve `key` to the placeholder string the surface actually rendered.
 * `document.documentElement.lang` can lag the rendered i18n strings on a
 * freshly opened or reused pooled surface, so a single `surfaceLang`
 * snapshot can pick the wrong locale and an exact `input[placeholder]`
 * selector never matches (Issues #874, #876). Instead this collects the
 * `placeholder` attributes present in the DOM and keeps the locale
 * resolution that is actually rendered. Polling until the budget ends
 * also absorbs the form-mount wait: while a pooled surface still shows
 * the previous form, none of the candidate strings are present.
 */
export const renderedPlaceholder = async (
	ctx: E2EContext,
	surface: LiveSurface,
	key: string,
	timeoutMs = 20_000,
): Promise<string | null> => {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const placeholders = (await ctx.evalJs(
			surface,
			`[...document.querySelectorAll("input[placeholder]")]
				.map((i) => i.getAttribute("placeholder"))`,
		)) as unknown;
		if (Array.isArray(placeholders)) {
			const present = new Set(
				placeholders.filter((p): p is string => typeof p === "string"),
			);
			for (const lang of SUPPORTED) {
				const value = await resolveLocaleKey(lang, key);
				if (value && present.has(value)) return value;
			}
		}
		await new Promise((resolve) => setTimeout(resolve, 400));
	}
	return null;
};
