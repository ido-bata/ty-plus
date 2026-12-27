import { expect, test } from "bun:test";
import { parseGroupFromText } from "../../../src/management/preset/group/catalog";
import {
	parsePresetCatalogJsonTextStrict,
	serializePresetCatalogJsonText,
} from "../../../src/management/preset/repo/json-text";
import {
	coerceSettings,
	DEFAULT_SETTINGS,
	mergeSettings,
} from "../../../src/management/setting/models/settings";
import {
	parseRecordsJsonValue,
	serializeRecords,
} from "../../../src/management/widget/record/types";
import {
	parseLayoutDocumentJsonText,
	serializePersistedLayoutDocument,
} from "../../../src/management/workspace/layout/document/gridModel";
import { readPanelPresetIdsFromSettingsJson } from "../../../src/management/workspace/persistence/store";
import fixture from "./compatibility.json";
import preferences from "./preferences.json";

test("CEP reads the same panel preferences and preserves saved layouts", () => {
	expect<Record<string, unknown>>(preferences.ui).toEqual({
		...DEFAULT_SETTINGS.ui,
		updateChannel: "beta",
	});
	expect(preferences.gestures).toEqual(DEFAULT_SETTINGS.gestures);
	const edited = mergeSettings(coerceSettings(preferences), {
		ui: { language: "ja", theme: "custom", accentColor: "#abcdef" },
		gestures: { alignment: false },
	});
	expect<Record<string, unknown>>(edited.ui).toEqual({
		...preferences.ui,
		language: "ja",
		theme: "custom",
		accentColor: "#abcdef",
	});
	expect(edited.gestures).toEqual({ anchorPoint: true, alignment: false });
	expect(edited.workspace).toMatchObject(preferences.workspace);
});

test("CEP preserves duplicate placements and rewrites all five layout shapes", () => {
	const result = fixture.layouts.map((layout) =>
		JSON.parse(
			serializePersistedLayoutDocument(
				parseLayoutDocumentJsonText(JSON.stringify(layout)),
			),
		),
	);
	const [current, array, legacy, versioned, empty] = fixture.layouts;
	expect(result).toEqual([
		current,
		{ gridCells: array },
		{ gridCells: !Array.isArray(legacy) && legacy?.items },
		{ gridCells: !Array.isArray(versioned) && versioned?.gridCells },
		empty,
	]);
});

test("CEP preserves the catalog, group membership and widget data", () => {
	const presets = parsePresetCatalogJsonTextStrict(
		JSON.stringify(fixture.presets),
	);
	expect(JSON.parse(serializePresetCatalogJsonText(presets))).toEqual(
		fixture.presets,
	);
	expect(parseGroupFromText(JSON.stringify(fixture.groups))).toEqual(
		fixture.groups.groups,
	);
	expect(
		JSON.parse(serializeRecords(parseRecordsJsonValue(fixture.widgets))),
	).toEqual(fixture.widgets);
	const settings = JSON.stringify(fixture.settings);
	expect(readPanelPresetIdsFromSettingsJson(settings, "panel-1")).toEqual([
		"p",
		"g",
	]);
	expect(readPanelPresetIdsFromSettingsJson(settings, "panel-5")).toEqual([]);
});
