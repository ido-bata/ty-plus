import { createFileRoute } from "@tanstack/react-router";
import {
	PolicyPage,
	type PolicySection,
} from "../../components/legal/PolicyPage";
import { i18n } from "../../i18n";
import { publicPageHead } from "../../lib/site";

const SECTIONS: readonly PolicySection[] = [
	{
		titleKey: "policies.terms.sections.service.title",
		bodyKey: "policies.terms.sections.service.body",
	},
	{
		titleKey: "policies.terms.sections.accounts.title",
		bodyKey: "policies.terms.sections.accounts.body",
	},
	{
		titleKey: "policies.terms.sections.content.title",
		bodyKey: "policies.terms.sections.content.body",
	},
	{
		titleKey: "policies.terms.sections.externalListings.title",
		bodyKey: "policies.terms.sections.externalListings.body",
	},
	{
		titleKey: "policies.terms.sections.prohibited.title",
		bodyKey: "policies.terms.sections.prohibited.body",
	},
	{
		titleKey: "policies.terms.sections.takedown.title",
		bodyKey: "policies.terms.sections.takedown.body",
	},
	{
		titleKey: "policies.terms.sections.availability.title",
		bodyKey: "policies.terms.sections.availability.body",
	},
	{
		titleKey: "policies.terms.sections.contact.title",
		bodyKey: "policies.terms.sections.contact.body",
	},
];

export const Route = createFileRoute("/(legal)/terms")({
	head: () =>
		publicPageHead("/terms", [
			{ title: i18n.t("policies.terms.metaTitle", { ns: "web" }) },
			{
				name: "description",
				content: i18n.t("policies.terms.metaDescription", { ns: "web" }),
			},
			{
				property: "og:title",
				content: i18n.t("policies.terms.metaTitle", { ns: "web" }),
			},
		]),
	component: TermsPage,
});

function TermsPage() {
	return (
		<PolicyPage
			titleKey="policies.terms.title"
			leadKey="policies.terms.lead"
			sections={SECTIONS}
		/>
	);
}
