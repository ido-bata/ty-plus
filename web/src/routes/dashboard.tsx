import { createFileRoute } from "@tanstack/react-router";
import { Dashboard } from "../components/publisher/Dashboard";
import {
	type Destination,
	destination,
} from "../components/publisher/navigation";
import { PublisherHeader } from "../components/publisher/workspace/PublisherHeader";
import { SiteHeader } from "../components/SiteHeader";
import { SiteMain } from "../components/SiteMain";
import { i18n } from "../i18n";

export const Route = createFileRoute("/dashboard")({
	validateSearch: (raw: Record<string, unknown>): Partial<Destination> => {
		const result = destination(raw);
		return result.view === "packages" ? {} : result;
	},
	head: () => ({
		meta: [
			{ title: i18n.t("dashboard.metaTitle", { ns: "web" }) },
			{ name: "robots", content: "noindex" },
			{
				name: "description",
				content: i18n.t("dashboard.metaDescription", { ns: "web" }),
			},
		],
	}),
	component: DashboardPage,
});

function DashboardPage() {
	const navigate = Route.useNavigate();
	const current = destination(Route.useSearch());
	return (
		<SiteMain>
			<Dashboard
				current={current}
				onNavigate={(next) =>
					void navigate({ search: next.view === "packages" ? {} : next })
				}
				renderHeader={({ principal, auth, onSignedOut, view, go }) =>
					principal && view !== "introduce" ? (
						<PublisherHeader
							principal={principal}
							auth={auth}
							onSignedOut={onSignedOut}
							view={view}
							go={go}
						/>
					) : (
						<SiteHeader />
					)
				}
			/>
		</SiteMain>
	);
}
