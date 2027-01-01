import type { CreatorPrincipal, PackageRecord } from "@ty-plus/catalog";
import { Button, Notice, Surface } from "@ty-plus/ui";
import { useCallback, useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import {
	type AuthClient,
	authClient,
	authErrorFromLocation,
	githubLoginUrl,
	googleLoginUrl,
} from "../../lib/api/auth";
import { describeApiError } from "../../lib/api/error-message";
import { isApiError } from "../../lib/api/http";
import { type PublisherClient, publisherClient } from "../../lib/api/publisher";
import { cluster, stack } from "../../styles/layout";
import * as s from "../../styles/site";
import { AccountBar } from "./AccountBar";
import { ListingForm } from "./ListingForm";
import { PackageActions } from "./PackageActions";
import { PackageList } from "./PackageList";
import { PublishForm } from "./PublishForm";

type SessionState =
	| { kind: "loading" }
	| { kind: "unauthenticated" }
	| { kind: "error"; message: string }
	| { kind: "ready" };

const DASHBOARD_RETURN_TO = "/dashboard";

const AUTH_ERROR_MESSAGE_KEYS: Record<string, string> = {
	cancelled: "dashboard.signIn.authError.cancelled",
	invalid_state: "dashboard.signIn.authError.invalidState",
	unauthenticated: "dashboard.signIn.authError.unauthenticated",
	service_unavailable: "dashboard.signIn.authError.serviceUnavailable",
	failed: "dashboard.signIn.authError.failed",
};

function readAuthError(): string | null {
	const code = authErrorFromLocation(window.location.search);
	return code ? (AUTH_ERROR_MESSAGE_KEYS[code] ?? null) : null;
}

const listSection = css({
	display: "flex",
	flexDirection: "column",
	gap: "1rem",
});

/**
 * Developer dashboard root: session guard + package management.
 *
 * Auth state is resolved client-side because the session is an HttpOnly
 * cookie — the prerendered HTML always shows the loading state and the
 * real state arrives after hydration.
 */
export function Dashboard({
	auth = authClient,
	publisher = publisherClient,
}: {
	auth?: AuthClient;
	publisher?: PublisherClient;
} = {}) {
	const { t } = useTranslation("web");
	const [authErrorKey, setAuthErrorKey] = useState<string | null>(null);
	const [session, setSession] = useState<SessionState>({ kind: "loading" });
	const [principal, setPrincipal] = useState<CreatorPrincipal | null>(null);
	const canPublishListings = principal?.role === "admin";
	const [packages, setPackages] = useState<PackageRecord[]>([]);
	const [listError, setListError] = useState<string | null>(null);
	const [listPending, setListPending] = useState(false);

	const refreshPackages = useCallback(async () => {
		setListPending(true);
		setListError(null);
		try {
			const response = await publisher.listPackages({ limit: 100 });
			setPackages(response.items);
		} catch (cause) {
			// A 401 here means the session expired between checks; drop back
			// to the signed-out state instead of showing a stale list.
			if (isApiError(cause) && cause.status === 401) {
				setSession({ kind: "unauthenticated" });
				setPrincipal(null);
				setPackages([]);
				return;
			}
			setListError(describeApiError(t, cause));
		} finally {
			setListPending(false);
		}
	}, [publisher, t]);

	useEffect(() => {
		setAuthErrorKey(readAuthError());
		let cancelled = false;
		(async () => {
			try {
				const current = await auth.getSession();
				if (cancelled) return;
				if (!current) {
					setSession({ kind: "unauthenticated" });
					return;
				}
				setPrincipal(current);
				setSession({ kind: "ready" });
				await refreshPackages();
			} catch (cause) {
				if (cancelled) return;
				setSession({
					kind: "error",
					message: describeApiError(t, cause),
				});
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [auth, refreshPackages, t]);

	const upsertPackage = useCallback((record: PackageRecord) => {
		setPackages((prev) => {
			const index = prev.findIndex(
				(item) => item.packageId === record.packageId,
			);
			if (index === -1) return [record, ...prev];
			const next = [...prev];
			next[index] = record;
			return next;
		});
	}, []);

	const handlePublished = useCallback(
		(record: PackageRecord) => {
			upsertPackage(record);
			void refreshPackages();
		},
		[refreshPackages, upsertPackage],
	);

	const handleSignedOut = useCallback(() => {
		setPrincipal(null);
		setPackages([]);
		setSession({ kind: "unauthenticated" });
	}, []);

	if (session.kind === "loading") {
		return (
			<p className={s.body} role="status">
				{t("dashboard.loading")}
			</p>
		);
	}

	if (session.kind === "error") {
		return (
			<Notice tone="error" role="alert">
				{session.message}
			</Notice>
		);
	}

	if (session.kind === "unauthenticated") {
		return (
			<Surface variant="default" padding="md">
				<div className={stack({ gap: 3 })}>
					<h2 className={s.h2}>{t("dashboard.signIn.title")}</h2>
					<p className={s.body}>{t("dashboard.signIn.body")}</p>
					{authErrorKey ? (
						<Notice tone="error" role="alert">
							{t(authErrorKey)}
						</Notice>
					) : null}
					<p className={s.muted}>
						<Trans
							i18nKey="dashboard.signIn.policyNote"
							ns="web"
							components={{
								// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
								1: <a className={s.link} href="/terms" />,
								// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
								2: <a className={s.link} href="/privacy" />,
							}}
						/>
					</p>
					<div className={cluster({ gap: 2 })}>
						<Button
							as="a"
							href={googleLoginUrl(DASHBOARD_RETURN_TO)}
							variant="primary"
						>
							{t("dashboard.signIn.buttonGoogle")}
						</Button>
						<Button
							as="a"
							href={githubLoginUrl(DASHBOARD_RETURN_TO)}
							variant="outline"
						>
							{t("dashboard.signIn.buttonGithub")}
						</Button>
					</div>
				</div>
			</Surface>
		);
	}

	return (
		<div className={stack({ gap: 6 })}>
			{principal ? (
				<AccountBar
					principal={principal}
					auth={auth}
					onSignedOut={handleSignedOut}
				/>
			) : null}

			<section className={listSection} aria-labelledby="dashboard-packages">
				<div className={cluster({ gap: 2, justify: "between" })}>
					<h2 className={s.h2} id="dashboard-packages">
						{t("dashboard.packages.title")}
					</h2>
					<Button
						type="button"
						variant="outline"
						onClick={() => void refreshPackages()}
						disabled={listPending}
					>
						{listPending
							? t("dashboard.packages.refreshing")
							: t("dashboard.packages.refresh")}
					</Button>
				</div>
				{listError ? (
					<Notice tone="error" role="alert">
						{listError}
					</Notice>
				) : null}
				<PackageList
					items={packages}
					renderActions={(pkg) => (
						<PackageActions
							pkg={pkg}
							canPublishListings={canPublishListings}
							publisher={publisher}
							onChanged={upsertPackage}
						/>
					)}
				/>
			</section>

			<section className={listSection} aria-labelledby="dashboard-publish">
				<h2 className={s.h2} id="dashboard-publish">
					{t("dashboard.publishSection.title")}
				</h2>
				<PublishForm publisher={publisher} onPublished={handlePublished} />
			</section>

			{canPublishListings ? (
				<section className={listSection} aria-labelledby="dashboard-listing">
					<h2 className={s.h2} id="dashboard-listing">
						{t("dashboard.listingSection.title")}
					</h2>
					<ListingForm publisher={publisher} onChanged={handlePublished} />
				</section>
			) : null}
		</div>
	);
}
