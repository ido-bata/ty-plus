import { Button } from "@ty-plus/ui";
import { Plus } from "lucide-react";
import type { JSX } from "react";
import { i18n } from "@/management/i18n/index";
import {
	AuthoringBusyStatus,
	authoringBusyClass,
} from "@/management/preset/authoring-layout";
import type { PresetIconEditorDraft } from "@/management/preset/icon/editor-state";
import { AccordionSection } from "@/management/setting/dialog/sections/content/AccordionSection";
import { css, cx } from "@/styled-system/css";
import { BaseIconCard } from "../cards/BaseIconCard";
import { ConditionRuleCard } from "../cards/ConditionRuleCard";
import type { ConditionRule } from "../condition-rules";

const columnClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "3",
});

const rulesColumnClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "2",
});

type CandidatePreset = { id: string; title: string; filePath: string };

export function ConditionRulesSection({
	baseIconDraft,
	onBaseIconDraftChange,
	conditionRules,
	candidatePresets,
	candidateDirs,
	busy,
	onChangeRule,
	onRemoveRule,
	onAddRule,
}: {
	baseIconDraft: PresetIconEditorDraft;
	onBaseIconDraftChange: (next: PresetIconEditorDraft) => void;
	conditionRules: readonly ConditionRule[];
	candidatePresets: CandidatePreset[];
	candidateDirs: string[];
	busy: boolean;
	onChangeRule: (index: number, next: ConditionRule) => void;
	onRemoveRule: (index: number) => void;
	onAddRule: () => void;
}): JSX.Element {
	return (
		<div className={columnClass}>
			{/* Issue #794: keep the status row outside the dimmed/inert
			    container so the spinner and "Saving…" label stay at full
			    contrast while the controls freeze. */}
			{busy ? <AuthoringBusyStatus /> : null}
			<div className={cx(columnClass, busy && authoringBusyClass)} inert={busy}>
				<BaseIconCard
					baseIconDraft={baseIconDraft}
					onBaseIconDraftChange={onBaseIconDraftChange}
				/>
				<AccordionSection
					title={i18n.t("presets:group.rules")}
					defaultOpen={true}
				>
					<div className={rulesColumnClass}>
						{conditionRules.map((r, i) => (
							<ConditionRuleCard
								key={r.id}
								rule={r}
								index={i}
								candidatePresets={candidatePresets}
								candidateDirs={candidateDirs}
								busy={busy}
								onChange={(next) => onChangeRule(i, next)}
								onRemove={() => onRemoveRule(i)}
							/>
						))}
						<Button
							type="button"
							variant="outline"
							fullWidth
							disabled={busy}
							onClick={onAddRule}
						>
							<Plus size={16} /> {i18n.t("presets:group.addRule")}
						</Button>
					</div>
				</AccordionSection>
			</div>
		</div>
	);
}
