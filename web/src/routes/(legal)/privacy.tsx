import { createFileRoute } from "@tanstack/react-router";
import {
	PolicyPage,
	type PolicySection,
} from "../../components/legal/PolicyPage";
import { i18n } from "../../i18n";
import { publicPageHead } from "../../lib/site";

const SECTIONS: readonly PolicySection[] = [
	{
		titleKey: "policies.privacy.sections.collect.title",
		bodyKey: "policies.privacy.sections.collect.body",
	},
	{
		titleKey: "policies.privacy.sections.notCollected.title",
		bodyKey: "policies.privacy.sections.notCollected.body",
	},
	{
		titleKey: "policies.privacy.sections.use.title",
		bodyKey: "policies.privacy.sections.use.body",
	},
	{
		titleKey: "policies.privacy.sections.storage.title",
		bodyKey: "policies.privacy.sections.storage.body",
	},
	{
		titleKey: "policies.privacy.sections.retention.title",
		bodyKey: "policies.privacy.sections.retention.body",
	},
	{
		titleKey: "policies.privacy.sections.contact.title",
		bodyKey: "policies.privacy.sections.contact.body",
	},
];

export const Route = createFileRoute("/(legal)/privacy")({
	head: () =>
		publicPageHead("/privacy", [
			{ title: i18n.t("policies.privacy.metaTitle", { ns: "web" }) },
			{
				name: "description",
				content: i18n.t("policies.privacy.metaDescription", { ns: "web" }),
			},
			{
				property: "og:title",
				content: i18n.t("policies.privacy.metaTitle", { ns: "web" }),
			},
		]),
	component: PrivacyPage,
});

function PrivacyPage() {
	return (
		<PolicyPage
			titleKey="policies.privacy.title"
			leadKey="policies.privacy.lead"
			sections={SECTIONS}
		/>
	);
}
