import { createFileRoute } from "@tanstack/react-router";
import {
	PolicyPage,
	type PolicySection,
} from "../../components/legal/PolicyPage";
import { i18n } from "../../i18n";
import { publicPageHead } from "../../lib/site";

const SECTIONS: readonly PolicySection[] = [
	{
		titleKey: "policies.submission.sections.who.title",
		bodyKey: "policies.submission.sections.who.body",
	},
	{
		titleKey: "policies.submission.sections.rights.title",
		bodyKey: "policies.submission.sections.rights.body",
	},
	{
		titleKey: "policies.submission.sections.format.title",
		bodyKey: "policies.submission.sections.format.body",
	},
	{
		titleKey: "policies.submission.sections.prohibited.title",
		bodyKey: "policies.submission.sections.prohibited.body",
	},
	{
		titleKey: "policies.submission.sections.moderation.title",
		bodyKey: "policies.submission.sections.moderation.body",
	},
	{
		titleKey: "policies.submission.sections.removal.title",
		bodyKey: "policies.submission.sections.removal.body",
	},
];

export const Route = createFileRoute("/(legal)/submission")({
	head: () =>
		publicPageHead("/submission", [
			{ title: i18n.t("policies.submission.metaTitle", { ns: "web" }) },
			{
				name: "description",
				content: i18n.t("policies.submission.metaDescription", { ns: "web" }),
			},
			{
				property: "og:title",
				content: i18n.t("policies.submission.metaTitle", { ns: "web" }),
			},
		]),
	component: SubmissionPage,
});

function SubmissionPage() {
	return (
		<PolicyPage
			titleKey="policies.submission.title"
			leadKey="policies.submission.lead"
			sections={SECTIONS}
		/>
	);
}
