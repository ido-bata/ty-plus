import type { CreatorPrincipal } from "@ty-plus/catalog";
import { Badge, Button, Notice } from "@ty-plus/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AuthClient } from "../../lib/api/auth";
import { describeApiError } from "../../lib/api/error-message";
import { cluster, stack } from "../../styles/layout";
import * as s from "../../styles/site";

export function AccountBar({
	principal,
	auth,
	onSignedOut,
}: {
	principal: CreatorPrincipal;
	auth: AuthClient;
	onSignedOut: () => void;
}) {
	const { t } = useTranslation("web");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const handleLogout = async () => {
		setPending(true);
		setError(null);
		try {
			await auth.logout();
			onSignedOut();
		} catch (cause) {
			setError(describeApiError(t, cause));
		} finally {
			setPending(false);
		}
	};

	return (
		<div className={stack({ gap: 2 })}>
			<div className={cluster({ gap: 3, justify: "between" })}>
				<p className={s.body}>
					{t("dashboard.account.signedInAs", {
						handle: principal.handle,
					})}
					{principal.role === "admin" ? (
						<>
							{" "}
							<Badge tone="accent">{t("dashboard.account.admin")}</Badge>
						</>
					) : null}
				</p>
				<Button
					type="button"
					variant="outline"
					onClick={handleLogout}
					disabled={pending}
				>
					{pending
						? t("dashboard.account.signingOut")
						: t("dashboard.account.signOut")}
				</Button>
			</div>
			{error ? (
				<Notice tone="error" role="alert">
					{error}
				</Notice>
			) : null}
		</div>
	);
}
