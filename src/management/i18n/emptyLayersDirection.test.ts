/**
 * Issue #537: `workspaceShell.backgroundPanel.emptyLayers` used to tell the
 * user to "add one with the buttons on the left" in every locale, but the
 * LayerListPanel add buttons sit ABOVE the list (addBar → list → actionBar).
 * Guard: the copy must never point at a left-side button again.
 */

import { describe, expect, it } from "vitest";

import deDialogs from "./locales/de/dialogs.json";
import enDialogs from "./locales/en/dialogs.json";
import esDialogs from "./locales/es/dialogs.json";
import frDialogs from "./locales/fr/dialogs.json";
import itDialogs from "./locales/it/dialogs.json";
import jaDialogs from "./locales/ja/dialogs.json";
import koDialogs from "./locales/ko/dialogs.json";
import ptDialogs from "./locales/pt/dialogs.json";
import ruDialogs from "./locales/ru/dialogs.json";
import zhDialogs from "./locales/zh/dialogs.json";

const DIALOGS = {
	de: deDialogs,
	en: enDialogs,
	es: esDialogs,
	fr: frDialogs,
	it: itDialogs,
	ja: jaDialogs,
	ko: koDialogs,
	pt: ptDialogs,
	ru: ruDialogs,
	zh: zhDialogs,
} as const;

// Left-direction words across the shipped locales (en "left", ja "左",
// zh "左", ko "왼쪽", es "izquierda", fr "gauche", de "links",
// it "sinistra", pt "esquerda", ru "слева").
const LEFT_DIRECTION =
	/left|izquierda|gauche|links|sinistra|esquerda|слева|왼쪽|左/i;

describe("workspaceShell.backgroundPanel.emptyLayers", () => {
	for (const [locale, dialogs] of Object.entries(DIALOGS)) {
		it(`${locale} does not point at left-side buttons`, () => {
			const text = (dialogs as typeof enDialogs).workspaceShell.backgroundPanel
				.emptyLayers;
			expect(text).toBeTruthy();
			expect(text).not.toMatch(LEFT_DIRECTION);
		});
	}
});
