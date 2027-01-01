import { Button } from "@ty-plus/ui";
import { Circle, CircleDot } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { cluster, stack } from "../../../styles/layout";
import * as s from "../../../styles/site";
import type { Destination } from "../navigation";
import { pageHeading } from "./page";

const content = css({
	paddingBlock: { base: "2rem", md: "5rem" },
	minHeight: "calc(100dvh - 11.5rem)",
});
const choices = css({
	display: "grid",
	gridTemplateColumns: "minmax(0, 1fr)",
	gap: "1rem",
	border: 0,
	margin: 0,
	padding: 0,
});
const choice = css({
	display: "grid",
	justifyItems: "start",
	gap: "0.25rem",
	minWidth: 0,
});
const choiceContent = css({
	display: "flex",
	alignItems: "center",
	whiteSpace: "normal",
	textAlign: "start",
	maxWidth: "100%",
	minWidth: 0,
	overflowWrap: "anywhere",
	minHeight: "2.75rem",
	padding: "0.625rem",
	gap: "0.5rem",
});
const divider = css({
	paddingBottom: "1rem",
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.subtle",
});
const continueAction = css({ width: "11.25rem", maxWidth: "100%" });
const continueLabel = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "center",
	width: "100%",
	minHeight: "2.75rem",
	paddingInline: "1rem",
	whiteSpace: "normal",
});
type Relationship = "own" | "introduce" | "redistribute";

export function RelationshipPicker({
	admin,
	go,
}: {
	admin: boolean;
	go: (next: Destination) => void;
}) {
	const { t } = useTranslation("web");
	const relationshipId = useId();
	const [relationship, setRelationship] = useState<Relationship | null>(null);
	return (
		<div className={`${content} ${stack({ gap: 4, align: "stretch" })}`}>
			<h1 className={pageHeading}>{t("dashboard.workspace.newSubmission")}</h1>
			<p className={`${s.body} ${divider}`}>
				{t("dashboard.workspace.relationshipLead")}
			</p>
			<fieldset className={choices}>
				<legend className={s.body} id={relationshipId}>
					{t("dashboard.workspace.relationshipLabel")}
				</legend>
				<div
					role="radiogroup"
					aria-labelledby={relationshipId}
					className={choices}
				>
					{(["own", "introduce", "redistribute"] as const).map((kind) => (
						<div className={choice} key={kind}>
							<Button
								type="button"
								variant="ghost"
								uiSize="content"
								role="radio"
								aria-checked={relationship === kind}
								aria-describedby={`${relationshipId}-${kind}`}
								disabled={kind === "introduce" && !admin}
								tabIndex={
									relationship === kind || (!relationship && kind === "own")
										? 0
										: -1
								}
								data-relationship={kind}
								onClick={() => setRelationship(kind)}
								onKeyDown={(event) => {
									if (
										![
											"ArrowDown",
											"ArrowRight",
											"ArrowUp",
											"ArrowLeft",
										].includes(event.key)
									)
										return;
									event.preventDefault();
									const radios = Array.from(
										event.currentTarget
											.closest('[role="radiogroup"]')
											?.querySelectorAll<HTMLButtonElement>(
												'[role="radio"]:not(:disabled)',
											) ?? [],
									);
									const index = radios.indexOf(event.currentTarget);
									const forward =
										event.key === "ArrowDown" || event.key === "ArrowRight";
									const next =
										radios[
											(index + (forward ? 1 : -1) + radios.length) %
												radios.length
										];
									const value = next?.dataset.relationship as
										| Relationship
										| undefined;
									if (value) {
										setRelationship(value);
										next?.focus();
									}
								}}
							>
								<span className={choiceContent}>
									{relationship === kind ? (
										<CircleDot aria-hidden size={18} />
									) : (
										<Circle aria-hidden size={18} />
									)}
									<span>{t(`dashboard.workspace.${kind}`)}</span>
								</span>
							</Button>
							<span id={`${relationshipId}-${kind}`} className={s.muted}>
								{t(`dashboard.workspace.${kind}Hint`)}
								{kind === "introduce" && !admin ? (
									<> {t("dashboard.workspace.adminOnly")}</>
								) : null}
							</span>
						</div>
					))}
				</div>
			</fieldset>
			<div className={cluster({ gap: 2 })}>
				<div className={continueAction}>
					<Button
						type="button"
						variant="primary"
						uiSize="content"
						fullWidth
						disabled={!relationship}
						onClick={() =>
							go({
								view: relationship === "introduce" ? "introduce" : "upload",
							})
						}
					>
						<span className={continueLabel}>
							{t("dashboard.workspace.continue")}
						</span>
					</Button>
				</div>
				<span className={s.muted}>{t("dashboard.workspace.noRequest")}</span>
			</div>
		</div>
	);
}
