import type { DisputeKind, DisputeReceipt } from "@ty-plus/catalog";
import { Button, Input, ListSelect, Notice, Textarea } from "@ty-plus/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { describeApiError } from "../../../lib/api/error-message";
import { publisherClient } from "../../../lib/api/publisher";
import { stack } from "../../../styles/layout";
import * as s from "../../../styles/site";

const DISPUTE_KINDS: DisputeKind[] = [
	"correction",
	"owner-management",
	"unauthorized-redistribution",
];

const HTTPS_OR_MAILTO_RE = /^(https:\/\/|mailto:)/;

const fieldLabel = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.25rem",
	fontSize: "xs",
	fontWeight: "medium",
	textTransform: "uppercase",
	letterSpacing: "wide",
	color: "text.muted",
});

const fieldError = css({
	fontSize: "xs",
	color: "status.error",
	textTransform: "none",
	letterSpacing: "normal",
});

/**
 * Public dispute intake for a catalog entry (Issue #1188). Posts to the
 * unauthenticated `POST /publisher/v1/disputes` endpoint and shows the
 * returned receipt number — the only handle the claimant gets back.
 */
export function DisputeForm({
	contentId,
	targetUrl,
}: {
	contentId: string;
	/** Canonical URL carried over from the listing, when present. */
	targetUrl?: string;
}) {
	const { t } = useTranslation("web");
	const [kind, setKind] = useState<DisputeKind>("correction");
	const [claimantName, setClaimantName] = useState("");
	const [replyTo, setReplyTo] = useState("");
	const [evidence, setEvidence] = useState("");
	const [detail, setDetail] = useState("");
	const [fieldErrors, setFieldErrors] = useState<{
		replyTo?: string;
	}>({});
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const [receipt, setReceipt] = useState<DisputeReceipt | null>(null);

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const trimmedReplyTo = replyTo.trim();
		const errors: { replyTo?: string } = {};
		if (
			trimmedReplyTo.length === 0 ||
			!HTTPS_OR_MAILTO_RE.test(trimmedReplyTo)
		) {
			errors.replyTo = t("catalog.dispute.errors.replyTo");
		}
		setFieldErrors(errors);
		setSubmitError(null);
		if (Object.keys(errors).length > 0) return;
		setPending(true);
		try {
			const result = await publisherClient.createDispute({
				kind,
				contentId,
				...(targetUrl ? { targetUrl } : {}),
				...(claimantName.trim().length > 0
					? { claimantName: claimantName.trim() }
					: {}),
				replyTo: trimmedReplyTo,
				...(evidence.trim().length > 0 ? { evidence: evidence.trim() } : {}),
				...(detail.trim().length > 0 ? { detail: detail.trim() } : {}),
			});
			setReceipt(result);
		} catch (cause) {
			setSubmitError(describeApiError(t, cause));
		} finally {
			setPending(false);
		}
	};

	if (receipt) {
		return (
			<Notice tone="success" role="status">
				{t("catalog.dispute.received", {
					receipt: receipt.receiptNumber,
				})}
			</Notice>
		);
	}

	return (
		<form className={stack({ gap: 2 })} onSubmit={handleSubmit}>
			<div className={fieldLabel}>
				<span>{t("catalog.dispute.kindLabel")}</span>
				<ListSelect
					aria-label={t("catalog.dispute.kindLabel")}
					value={kind}
					onChange={(value) => setKind(value as DisputeKind)}
					options={DISPUTE_KINDS.map((value) => ({
						value,
						label: t(`catalog.dispute.kinds.${value}`),
					}))}
				/>
			</div>
			<Input
				label={t("catalog.dispute.claimantNameLabel")}
				name="claimantName"
				value={claimantName}
				onChange={(event) => setClaimantName(event.target.value)}
				autoComplete="name"
			/>
			<div className={stack({ gap: 1 })}>
				<Input
					label={t("catalog.dispute.replyToLabel")}
					name="replyTo"
					value={replyTo}
					onChange={(event) => setReplyTo(event.target.value)}
					required
					error={fieldErrors.replyTo}
					autoComplete="email"
					spellCheck={false}
				/>
				<span className={s.muted}>{t("catalog.dispute.replyToHint")}</span>
			</div>
			<div className={fieldLabel}>
				<label htmlFor="dispute-evidence">
					{t("catalog.dispute.evidenceLabel")}
				</label>
				<Textarea
					id="dispute-evidence"
					name="evidence"
					value={evidence}
					onChange={(event) => setEvidence(event.target.value)}
					rows={2}
				/>
			</div>
			<div className={fieldLabel}>
				<label htmlFor="dispute-detail">
					{t("catalog.dispute.detailLabel")}
				</label>
				<Textarea
					id="dispute-detail"
					name="detail"
					value={detail}
					onChange={(event) => setDetail(event.target.value)}
					rows={3}
				/>
			</div>
			<div>
				<Button type="submit" variant="default" disabled={pending}>
					{pending
						? t("catalog.dispute.submitting")
						: t("catalog.dispute.submit")}
				</Button>
			</div>
			{submitError ? (
				<Notice tone="error" role="alert">
					{submitError}
				</Notice>
			) : null}
			{fieldErrors.replyTo ? (
				<span className={fieldError}>{fieldErrors.replyTo}</span>
			) : null}
		</form>
	);
}
