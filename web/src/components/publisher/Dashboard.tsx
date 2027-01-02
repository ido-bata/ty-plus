import type { CreatorPrincipal, PackageRecord } from "@ty-plus/catalog";
import { Button, Notice, Surface } from "@ty-plus/ui";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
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
import { cluster, stack, webFrame } from "../../styles/layout";
import * as s from "../../styles/site";
import type { Destination, View } from "./navigation";
import { WorkspaceViews } from "./workspace/Views";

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

const authArea = css({
	paddingBlock: { base: "2rem", md: "4rem" },
});

export type DashboardHeader = (options: {
	principal: CreatorPrincipal | null;
	auth: AuthClient;
	onSignedOut: () => void;
	view: View;
	go: (next: Destination) => void;
}) => ReactNode;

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
	current,
	onNavigate,
	renderHeader,
}: {
	auth?: AuthClient;
	publisher?: PublisherClient;
	current?: Destination;
	onNavigate?: (next: Destination) => void;
	renderHeader?: DashboardHeader;
} = {}) {
	const { t } = useTranslation("web");
	const [authErrorKey, setAuthErrorKey] = useState<string | null>(null);
	const [session, setSession] = useState<SessionState>({ kind: "loading" });
	const [principal, setPrincipal] = useState<CreatorPrincipal | null>(null);
	const [packages, setPackages] = useState<PackageRecord[]>([]);
	const [listError, setListError] = useState<string | null>(null);
	const [listPending, setListPending] = useState(false);

	const handleSignedOut = useCallback(() => {
		setPrincipal(null);
		setPackages([]);
		setSession({ kind: "unauthenticated" });
	}, []);

	const guardedPublisher = useMemo(
		() =>
			new Proxy(publisher, {
				get(target, key, receiver) {
					const value = Reflect.get(target, key, receiver);
					if (typeof value !== "function") return value;
					return (...args: unknown[]) =>
						Promise.resolve()
							.then(() => value.apply(target, args))
							.catch((cause: unknown) => {
								if (isApiError(cause) && cause.status === 401) {
									handleSignedOut();
								}
								throw cause;
							});
				},
			}),
		[publisher, handleSignedOut],
	);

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

	const publicHeader = renderHeader?.({
		principal: null,
		auth,
		onSignedOut: handleSignedOut,
		view: "packages",
		go: onNavigate ?? (() => {}),
	});

	if (session.kind === "loading") {
		return (
			<>
				{publicHeader}
				<div id="main" tabIndex={-1} className={webFrame}>
					<div className={authArea}>
						<h1 className={s.h1}>{t("dashboard.title")}</h1>
						<p className={s.body} role="status">
							{t("dashboard.loading")}
						</p>
					</div>
				</div>
			</>
		);
	}

	if (session.kind === "error") {
		return (
			<>
				{publicHeader}
				<div id="main" tabIndex={-1} className={webFrame}>
					<div className={authArea}>
						<h1 className={s.h1}>{t("dashboard.title")}</h1>
						<Notice tone="error" role="alert">
							{session.message}
						</Notice>
					</div>
				</div>
			</>
		);
	}

	if (session.kind === "unauthenticated") {
		return (
			<>
				{publicHeader}
				<div id="main" tabIndex={-1} className={webFrame}>
					<div className={authArea}>
						<Surface variant="default" padding="md">
							<div className={stack({ gap: 3 })}>
								<h1 className={s.h1}>{t("dashboard.signIn.title")}</h1>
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
					</div>
				</div>
			</>
		);
	}

	if (!principal) return null;
	return (
		<WorkspaceViews
			key={`${principal.creatorId}:${principal.role}`}
			principal={principal}
			auth={auth}
			publisher={guardedPublisher}
			items={packages}
			current={current}
			onNavigate={onNavigate}
			onSignedOut={handleSignedOut}
			onChanged={upsertPackage}
			onRefresh={() => void refreshPackages()}
			listError={listError}
			listPending={listPending}
			renderHeader={renderHeader}
		/>
	);
}
