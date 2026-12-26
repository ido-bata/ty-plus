/**
 * Dynamic imports are not resolved at runtime in CEP's Bun.build single bundle.
 * Bundle translation JSONs with static imports and pass them to i18n.init({ resources }).
 * Regenerate: node scripts/write-i18n-bundled-resources.mjs
 */

import type { Resource } from "i18next";

import deContextMenu from "@/management/i18n/locales/de/contextMenu.json";
import deDialogs from "@/management/i18n/locales/de/dialogs.json";
import deLocaleNames from "@/management/i18n/locales/de/locale-names.json";
import deOnboarding from "@/management/i18n/locales/de/onboarding.json";
import deOnline from "@/management/i18n/locales/de/online.json";
import dePresets from "@/management/i18n/locales/de/presets.json";
import deSettings from "@/management/i18n/locales/de/settings.json";
import deWidgets from "@/management/i18n/locales/de/widgets.json";
import deWorkspace from "@/management/i18n/locales/de/workspace.json";
import enContextMenu from "@/management/i18n/locales/en/contextMenu.json";
import enDialogs from "@/management/i18n/locales/en/dialogs.json";
import enLocaleNames from "@/management/i18n/locales/en/locale-names.json";
import enOnboarding from "@/management/i18n/locales/en/onboarding.json";
import enOnline from "@/management/i18n/locales/en/online.json";
import enPresets from "@/management/i18n/locales/en/presets.json";
import enSettings from "@/management/i18n/locales/en/settings.json";
import enShared from "@/management/i18n/locales/en/shared.json";
import enWidgets from "@/management/i18n/locales/en/widgets.json";
import enWorkspace from "@/management/i18n/locales/en/workspace.json";
import esContextMenu from "@/management/i18n/locales/es/contextMenu.json";
import esDialogs from "@/management/i18n/locales/es/dialogs.json";
import esLocaleNames from "@/management/i18n/locales/es/locale-names.json";
import esOnboarding from "@/management/i18n/locales/es/onboarding.json";
import esOnline from "@/management/i18n/locales/es/online.json";
import esPresets from "@/management/i18n/locales/es/presets.json";
import esSettings from "@/management/i18n/locales/es/settings.json";
import esWidgets from "@/management/i18n/locales/es/widgets.json";
import esWorkspace from "@/management/i18n/locales/es/workspace.json";
import frContextMenu from "@/management/i18n/locales/fr/contextMenu.json";
import frDialogs from "@/management/i18n/locales/fr/dialogs.json";
import frLocaleNames from "@/management/i18n/locales/fr/locale-names.json";
import frOnboarding from "@/management/i18n/locales/fr/onboarding.json";
import frOnline from "@/management/i18n/locales/fr/online.json";
import frPresets from "@/management/i18n/locales/fr/presets.json";
import frSettings from "@/management/i18n/locales/fr/settings.json";
import frWidgets from "@/management/i18n/locales/fr/widgets.json";
import frWorkspace from "@/management/i18n/locales/fr/workspace.json";
import itContextMenu from "@/management/i18n/locales/it/contextMenu.json";
import itDialogs from "@/management/i18n/locales/it/dialogs.json";
import itLocaleNames from "@/management/i18n/locales/it/locale-names.json";
import itOnboarding from "@/management/i18n/locales/it/onboarding.json";
import itOnline from "@/management/i18n/locales/it/online.json";
import itPresets from "@/management/i18n/locales/it/presets.json";
import itSettings from "@/management/i18n/locales/it/settings.json";
import itWidgets from "@/management/i18n/locales/it/widgets.json";
import itWorkspace from "@/management/i18n/locales/it/workspace.json";
import jaContextMenu from "@/management/i18n/locales/ja/contextMenu.json";
import jaDialogs from "@/management/i18n/locales/ja/dialogs.json";
import jaLocaleNames from "@/management/i18n/locales/ja/locale-names.json";
import jaOnboarding from "@/management/i18n/locales/ja/onboarding.json";
import jaOnline from "@/management/i18n/locales/ja/online.json";
import jaPresets from "@/management/i18n/locales/ja/presets.json";
import jaSettings from "@/management/i18n/locales/ja/settings.json";
import jaShared from "@/management/i18n/locales/ja/shared.json";
import jaWidgets from "@/management/i18n/locales/ja/widgets.json";
import jaWorkspace from "@/management/i18n/locales/ja/workspace.json";
import koContextMenu from "@/management/i18n/locales/ko/contextMenu.json";
import koDialogs from "@/management/i18n/locales/ko/dialogs.json";
import koLocaleNames from "@/management/i18n/locales/ko/locale-names.json";
import koOnboarding from "@/management/i18n/locales/ko/onboarding.json";
import koOnline from "@/management/i18n/locales/ko/online.json";
import koPresets from "@/management/i18n/locales/ko/presets.json";
import koSettings from "@/management/i18n/locales/ko/settings.json";
import koWidgets from "@/management/i18n/locales/ko/widgets.json";
import koWorkspace from "@/management/i18n/locales/ko/workspace.json";
import ptContextMenu from "@/management/i18n/locales/pt/contextMenu.json";
import ptDialogs from "@/management/i18n/locales/pt/dialogs.json";
import ptLocaleNames from "@/management/i18n/locales/pt/locale-names.json";
import ptOnboarding from "@/management/i18n/locales/pt/onboarding.json";
import ptOnline from "@/management/i18n/locales/pt/online.json";
import ptPresets from "@/management/i18n/locales/pt/presets.json";
import ptSettings from "@/management/i18n/locales/pt/settings.json";
import ptWidgets from "@/management/i18n/locales/pt/widgets.json";
import ptWorkspace from "@/management/i18n/locales/pt/workspace.json";
import ruContextMenu from "@/management/i18n/locales/ru/contextMenu.json";
import ruDialogs from "@/management/i18n/locales/ru/dialogs.json";
import ruLocaleNames from "@/management/i18n/locales/ru/locale-names.json";
import ruOnboarding from "@/management/i18n/locales/ru/onboarding.json";
import ruOnline from "@/management/i18n/locales/ru/online.json";
import ruPresets from "@/management/i18n/locales/ru/presets.json";
import ruSettings from "@/management/i18n/locales/ru/settings.json";
import ruWidgets from "@/management/i18n/locales/ru/widgets.json";
import ruWorkspace from "@/management/i18n/locales/ru/workspace.json";
import zhContextMenu from "@/management/i18n/locales/zh/contextMenu.json";
import zhDialogs from "@/management/i18n/locales/zh/dialogs.json";
import zhLocaleNames from "@/management/i18n/locales/zh/locale-names.json";
import zhOnboarding from "@/management/i18n/locales/zh/onboarding.json";
import zhOnline from "@/management/i18n/locales/zh/online.json";
import zhPresets from "@/management/i18n/locales/zh/presets.json";
import zhSettings from "@/management/i18n/locales/zh/settings.json";
import zhWidgets from "@/management/i18n/locales/zh/widgets.json";
import zhWorkspace from "@/management/i18n/locales/zh/workspace.json";

/** Locale display names indexed by locale code, for each UI locale */
export const BUNDLED_LOCALE_NAMES: Record<string, Record<string, string>> = {
	en: enLocaleNames,
	ja: jaLocaleNames,
	de: deLocaleNames,
	fr: frLocaleNames,
	es: esLocaleNames,
	it: itLocaleNames,
	ko: koLocaleNames,
	pt: ptLocaleNames,
	ru: ruLocaleNames,
	zh: zhLocaleNames,
};

export const BUNDLED_I18N_RESOURCES: Resource = {
	en: {
		shared: enShared,
		contextMenu: enContextMenu,
		onboarding: enOnboarding,
		presets: enPresets,
		workspace: enWorkspace,
		settings: enSettings,
		widgets: enWidgets,
		dialogs: enDialogs,
		online: enOnline,
	},
	ja: {
		shared: jaShared,
		contextMenu: jaContextMenu,
		onboarding: jaOnboarding,
		presets: jaPresets,
		workspace: jaWorkspace,
		settings: jaSettings,
		widgets: jaWidgets,
		dialogs: jaDialogs,
		online: jaOnline,
	},
	de: {
		shared: enShared,
		contextMenu: deContextMenu,
		onboarding: deOnboarding,
		presets: dePresets,
		workspace: deWorkspace,
		settings: deSettings,
		widgets: deWidgets,
		dialogs: deDialogs,
		online: deOnline,
	},
	fr: {
		shared: enShared,
		contextMenu: frContextMenu,
		onboarding: frOnboarding,
		presets: frPresets,
		workspace: frWorkspace,
		settings: frSettings,
		widgets: frWidgets,
		dialogs: frDialogs,
		online: frOnline,
	},
	zh: {
		shared: enShared,
		contextMenu: zhContextMenu,
		onboarding: zhOnboarding,
		presets: zhPresets,
		workspace: zhWorkspace,
		settings: zhSettings,
		widgets: zhWidgets,
		dialogs: zhDialogs,
		online: zhOnline,
	},
	es: {
		shared: enShared,
		contextMenu: esContextMenu,
		onboarding: esOnboarding,
		presets: esPresets,
		workspace: esWorkspace,
		settings: esSettings,
		widgets: esWidgets,
		dialogs: esDialogs,
		online: esOnline,
	},
	ko: {
		shared: enShared,
		contextMenu: koContextMenu,
		onboarding: koOnboarding,
		presets: koPresets,
		workspace: koWorkspace,
		settings: koSettings,
		widgets: koWidgets,
		dialogs: koDialogs,
		online: koOnline,
	},
	pt: {
		shared: enShared,
		contextMenu: ptContextMenu,
		onboarding: ptOnboarding,
		presets: ptPresets,
		workspace: ptWorkspace,
		settings: ptSettings,
		widgets: ptWidgets,
		dialogs: ptDialogs,
		online: ptOnline,
	},
	it: {
		shared: enShared,
		contextMenu: itContextMenu,
		onboarding: itOnboarding,
		presets: itPresets,
		workspace: itWorkspace,
		settings: itSettings,
		widgets: itWidgets,
		dialogs: itDialogs,
		online: itOnline,
	},
	ru: {
		shared: enShared,
		contextMenu: ruContextMenu,
		onboarding: ruOnboarding,
		presets: ruPresets,
		workspace: ruWorkspace,
		settings: ruSettings,
		widgets: ruWidgets,
		dialogs: ruDialogs,
		online: ruOnline,
	},
};
