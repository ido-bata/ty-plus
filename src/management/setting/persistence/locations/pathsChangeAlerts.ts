import { i18n } from "@/management/i18n/index";

export type PanelConfirmFn = (
	message: string,
	confirmLabel: string,
) => Promise<boolean>;
export type PanelNotifyFn = (message: string) => void;

export const askPathChangeConfirm = async (
	confirm: PanelConfirmFn,
	pathLabel: string,
	previousValue: string,
	nextValue: string,
	isSupportRoot: boolean,
): Promise<"yes" | "cancel"> =>
	(await confirm(
		[
			isSupportRoot ? "Change the Support Root?" : `Change ${pathLabel}?`,
			"",
			`Current: ${previousValue || "(not set)"}`,
			`New: ${nextValue || "(not set)"}`,
			"",
			"OK: Yes / Cancel: No",
		].join("\n"),
		i18n.t("shared:actions.confirm"),
	))
		? "yes"
		: "cancel";

/**
 * Yes = copy, No = path only, Cancel = abort (second confirm when user declines copy).
 */
export const askSupportRootCopyConfirm = async (
	confirm: PanelConfirmFn,
): Promise<"yes" | "no" | "cancel"> => {
	const wantsCopy = await confirm(
		[
			"Copy settings and the ty-plus folder to the new Support Root?",
			"",
			"OK: Yes / Cancel: No",
		].join("\n"),
		i18n.t("shared:actions.yes"),
	);
	if (wantsCopy) {
		return "yes";
	}

	const withoutCopy = await confirm(
		[
			"Continue without copying?",
			"",
			"OK: Change path only / Cancel: Abort",
		].join("\n"),
		i18n.t("shared:actions.yes"),
	);
	if (withoutCopy) {
		return "no";
	}
	return "cancel";
};

export const askDeleteSourceConfirm = async (
	confirm: PanelConfirmFn,
	sourceRoot: string,
): Promise<"yes" | "no"> =>
	(await confirm(
		[
			"Copy complete. Delete the source ty-plus and data folders?",
			sourceRoot,
			"",
			"OK: Yes / Cancel: No",
		].join("\n"),
		i18n.t("shared:buttons.delete"),
	))
		? "yes"
		: "no";

export const showSupportRootCopyCompleteAlert = async (
	notify: PanelNotifyFn,
): Promise<void> => {
	notify("Ty Plus: Copy to the new Support Root is complete.");
};

export const showSupportRootChangeCompleteAlert = async (
	notify: PanelNotifyFn,
	toSupportRoot: string,
): Promise<void> => {
	notify(
		[
			"Ty Plus: Support Root change is complete.",
			"",
			`Current: ${toSupportRoot}`,
			"",
			"Restart After Effects to apply the change.",
		].join("\n"),
	);
};
