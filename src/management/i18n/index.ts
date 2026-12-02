/**
 * i18next initialization for ty-plus CEP extension
 * Since dynamic imports are not resolved at runtime in CEP's Bun.build single bundle,
 * translations are passed via `bundled-resources.ts` to `resources` (do not use `loadTranslation`).
 */

import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { BUNDLED_I18N_RESOURCES } from "@/management/i18n/bundled-resources";
import {
	DEFAULT_LOCALE,
	getStoredLocaleAsync,
	NAMESPACES,
	type SupportedLocale,
	saveLocaleAsync,
} from "@/management/i18n/config";
import {
	DEFAULT_CEP_SHELL_LOCALE,
	type CepShellLocale,
} from "@/management/i18n/locale-storage";

let initPromise: Promise<typeof i18n> | null = null;

/**
 * Issue #935: the stored-locale read resolves the managed root through an
 * ExtendScript `evalScript` round trip whose own timeout is measured in
 * minutes. A dropped callback would otherwise hold every surface's first
 * paint hostage. Bound the boot-time read; on timeout we boot with the
 * default locale and re-resolve in the background.
 */
const BOOT_LOCALE_READ_TIMEOUT_MS = 4_000;

/**
 * Initialize i18next with idempotent guard (safe to await from boot + provider).
 */
export async function initializeI18n(win: Window): Promise<typeof i18n> {
	if (i18n.isInitialized) {
		return i18n;
	}
	if (initPromise) {
		return initPromise;
	}

	let localeReadTimedOut = false;
	const initialLocale = await Promise.race([
		getStoredLocaleAsync(win),
		new Promise<CepShellLocale>((resolve) => {
			setTimeout(() => {
				localeReadTimedOut = true;
				resolve(DEFAULT_CEP_SHELL_LOCALE);
			}, BOOT_LOCALE_READ_TIMEOUT_MS);
		}),
	]);

	initPromise = i18n
		.use(initReactI18next)
		.init({
			resources: BUNDLED_I18N_RESOURCES,
			lng: initialLocale,
			fallbackLng: DEFAULT_LOCALE,
			supportedLngs: Object.keys(BUNDLED_I18N_RESOURCES),
			ns: [...NAMESPACES],
			defaultNS: "common",
			fallbackNS: "common",

			interpolation: {
				escapeValue: false,
			},

			react: {
				useSuspense: false,
			},

			debug: false,

			keySeparator: ".",
			nsSeparator: ":",
		})
		.then(() => {
			if (typeof document !== "undefined") {
				document.documentElement.lang = initialLocale;
			}
			return i18n;
		});

	if (localeReadTimedOut) {
		// The boot-time read timed out; storage may still answer later.
		// Re-resolve once and apply the stored locale without writing it
		// back (a read must not become a persistence side effect).
		void initPromise.then(() =>
			getStoredLocaleAsync(win).then((locale) => {
				if (locale === initialLocale) {
					return;
				}
				void i18n.changeLanguage(locale);
				if (typeof document !== "undefined") {
					document.documentElement.lang = locale;
				}
			}),
		);
	}

	return initPromise;
}

/**
 * Change language at runtime
 */
export async function changeLanguage(locale: SupportedLocale): Promise<void> {
	await i18n.changeLanguage(locale);
	await saveLocaleAsync(window, locale);

	if (typeof document !== "undefined") {
		document.documentElement.lang = locale;
	}
}

export { i18n };
