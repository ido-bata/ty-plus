import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "../../i18n";
import { PolicyPage, type PolicySection } from "./PolicyPage";

/**
 * Contract for the shared policy page shell (#1024): the three public
 * policy routes (/terms, /privacy, /submission) render through this single
 * component, so section markup, translated bodies, and the shared prose
 * link set are pinned here once instead of per route.
 */
const TERMS_SECTIONS: readonly PolicySection[] = [
	{
		titleKey: "policies.terms.sections.prohibited.title",
		bodyKey: "policies.terms.sections.prohibited.body",
	},
	{
		titleKey: "policies.terms.sections.contact.title",
		bodyKey: "policies.terms.sections.contact.body",
	},
];

describe("PolicyPage contract", () => {
	it("renders the translated title, lead, and section headings", () => {
		const html = renderToString(
			<PolicyPage
				titleKey="policies.terms.title"
				leadKey="policies.terms.lead"
				sections={TERMS_SECTIONS}
			/>,
		);
		expect(html).toContain("<h1");
		expect(html).toContain("Terms of service");
		expect(html).toContain("Prohibited use");
		expect(html).toContain("Contact");
	});

	it("resolves numbered prose links through the shared link set", () => {
		const html = renderToString(
			<PolicyPage
				titleKey="policies.terms.title"
				leadKey="policies.terms.lead"
				sections={TERMS_SECTIONS}
			/>,
		);
		// prohibited.body embeds <3>Submission policy</3>; contact.body <4>Issues</4>.
		expect(html).toContain('href="/submission"');
		expect(html).toContain("Submission policy");
		expect(html).toContain("GitHub Issues");
	});

	it("policy bodies match the implemented delete and report contract", async () => {
		const { i18n } = await import("../../i18n");
		// #1030: revoke blocks access immediately; physical archive deletion is
		// best-effort cleanup, so the terms must not promise a guaranteed erase.
		const takedown = i18n.t("policies.terms.sections.takedown.body", {
			ns: "web",
		});
		expect(takedown).not.toContain("deletes the stored archive");
		expect(takedown).toContain("not guaranteed");
		// The catalog UI has no report button yet; the policy must say reports
		// go through the authenticated publisher API instead of implying a UI.
		const moderation = i18n.t("policies.submission.sections.moderation.body", {
			ns: "web",
		});
		expect(moderation).toContain("does not yet provide a report button");
	});

	it("every policy page section key resolves to a translation", async () => {
		const { i18n } = await import("../../i18n");
		const prefixes = [
			"policies.terms",
			"policies.privacy",
			"policies.submission",
		];
		for (const prefix of prefixes) {
			for (const leaf of ["metaTitle", "metaDescription", "title", "lead"]) {
				const value = i18n.t(`${prefix}.${leaf}`, { ns: "web" });
				expect(value, `${prefix}.${leaf}`).not.toBe(`${prefix}.${leaf}`);
			}
		}
	});
});
