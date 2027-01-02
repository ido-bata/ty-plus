import { PACKAGE_SEMVER_PATTERN, type PackageRecord } from "@ty-plus/catalog";
import { Button, Checkbox, Input, Notice } from "@ty-plus/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { describeApiError } from "../../../lib/api/error-message";
import type { PublisherClient } from "../../../lib/api/publisher";
import { compareSemver } from "../../../lib/version";
import { stack } from "../../../styles/layout";
import * as s from "../../../styles/site";

const fieldGrid = css({
	display: "grid",
	gridTemplateColumns: {
		base: "minmax(0, 1fr)",
		sm: "repeat(2, minmax(0, 1fr))",
	},
	gap: "0.75rem",
});

/**
 * Explicit work-version operation for an external listing (Issue
 * #1208). Separate from the listing correction form: a strict SemVer
 * increase is an ordinary update, while a regression or clearing to
 * unknown is a correction that records its reason on the consent
 * entry. The section shows the current → new diff before submitting.
 */
export function ListingVersionSection({
	pkg,
	publisher,
	onChanged,
}: {
	pkg: PackageRecord;
	publisher: PublisherClient;
	onChanged: (record: PackageRecord) => void;
}) {
	const { t } = useTranslation("web");
	const [version, setVersion] = useState(pkg.version ?? "");
	const [unknown, setUnknown] = useState(pkg.version === undefined);
	const [reason, setReason] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [fieldError, setFieldError] = useState<string | null>(null);

	const current = pkg.version ?? null;
	const draft = version.trim();
	const target = unknown ? null : draft === "" ? undefined : draft;
	const dirty = target !== undefined && target !== current;
	// Mirrors the server rule: on a published listing anything that is
	// not a strict SemVer increase over the live baseline is a
	// correction and needs a recorded reason.
	const needsReason =
		pkg.status === "published" &&
		dirty &&
		(target === null ||
			(current !== null && compareSemver(target, current) <= 0));

	const submit = async () => {
		setError(null);
		setFieldError(null);
		if (target === undefined) {
			setFieldError(t("dashboard.form.errors.required"));
			return;
		}
		if (target !== null && !PACKAGE_SEMVER_PATTERN.test(target)) {
			setFieldError(t("dashboard.form.errors.version"));
			return;
		}
		const trimmedReason = reason.trim();
		if (needsReason && trimmedReason.length === 0) {
			setFieldError(t("dashboard.listing.versionReasonRequired"));
			return;
		}
		if (!dirty) return;
		setPending(true);
		try {
			const record = await publisher.updateListingVersion(pkg.packageId, {
				version: target,
				expectedRevision: pkg.revision,
				...(trimmedReason.length > 0
					? { correction: { reason: trimmedReason } }
					: {}),
			});
			onChanged(record);
			setVersion(record.version ?? "");
			setUnknown(record.version === undefined);
			setReason("");
		} catch (cause) {
			setError(describeApiError(t, cause));
		} finally {
			setPending(false);
		}
	};

	return (
		<section
			className={stack({ gap: 2, align: "stretch" })}
			aria-label={t("dashboard.listing.versionSectionTitle")}
		>
			<h3 className={s.h3}>{t("dashboard.listing.versionSectionTitle")}</h3>
			<p className={s.body}>
				{t("dashboard.listing.versionSectionLead", {
					current: current ?? t("dashboard.listing.versionUnknown"),
				})}
			</p>
			<div className={fieldGrid}>
				<Input
					label={t("dashboard.listing.versionNewLabel")}
					name="listingVersion"
					value={version}
					onChange={(event) => {
						setVersion(event.target.value);
						setUnknown(false);
						setFieldError(null);
					}}
					disabled={unknown}
					error={fieldError ?? undefined}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.listing.versionReasonLabel")}
					name="listingVersionReason"
					value={reason}
					onChange={(event) => setReason(event.target.value)}
					error={
						needsReason && reason.trim().length === 0
							? t("dashboard.listing.versionReasonRequired")
							: undefined
					}
					autoComplete="off"
					spellCheck={false}
				/>
			</div>
			<Checkbox
				label={t("dashboard.listing.versionUnknownCheck")}
				checked={unknown}
				onChange={(event) => {
					setUnknown(event.target.checked);
					setFieldError(null);
				}}
			/>
			{needsReason ? (
				<p className={s.body}>{t("dashboard.listing.versionReasonHint")}</p>
			) : null}
			<div>
				<Button
					type="button"
					variant="secondary"
					disabled={pending || !dirty}
					onClick={() => void submit()}
				>
					{pending
						? t("dashboard.listing.versionSaving")
						: t("dashboard.listing.versionSave")}
				</Button>
			</div>
			{error ? (
				<Notice tone="error" role="alert">
					{error}
				</Notice>
			) : null}
		</section>
	);
}
