import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { verifyPreset, verifyRejection } from "./preset";

function fixture() {
	const before = {
		session: "test-session-captions-01",
		build: "synthetic",
		os: "fixture",
		ae: "fixture",
		comp: 9,
		fps: 30,
		layers: [2, 5, 9].map((id, index) => ({
			id,
			renamed: false,
			index: index + 1,
			selected: index !== 1,
			effects: 0,
			effectTypes: [] as string[],
			opacity: 82,
			keys: [],
			inPoint: 1,
			outPoint: 5,
			locked: false,
			expression: false,
		})),
		state: {
			session: "test-session-captions-01",
			status: "Double-click a preset.",
			pending: false,
			editing: { busy: false },
			tiles: ["a", "b"].map((placement, i) => ({
				preset: "id",
				placement,
				title: "Slide",
				unavailable: null as string | null,
				x: 8,
				y: 48 + 32 * i,
				w: 210,
				h: 28,
			})),
		},
	};
	const applied = structuredClone(before);
	applied.state.status = "Preset applied. Check the result in AE.";
	for (const layer of applied.layers.filter((l) => l.selected)) {
		layer.effects++;
		layer.effectTypes.push("fixtureEffect");
	}
	const reopened = structuredClone(applied);
	reopened.state.status = "Double-click a preset.";
	const undo = structuredClone(before);
	const verify = () =>
		verifyPreset("fixtureEffect", before, applied, reopened, undo);
	return { before, applied, reopened, undo, verify };
}

test("the read-only JSX probe emits the layer records consumed by the verifier", async () => {
	const script = await Bun.file(
		new URL("../panel/tests/observe.jsx", import.meta.url),
	).text();
	const { before, applied, reopened, undo } = fixture();
	const capture = (record: typeof before) => {
		const { layers, state, session, build, ...comp } = record;
		const activeItem = {
			id: comp.comp,
			frameRate: comp.fps,
			numLayers: layers.length,
			layer(index: number) {
				const row = layers[index - 1];
				return {
					...row,
					name: row.renamed ? `Recalled ${row.id}` : "Temporary",
					property(matchName: string) {
						if (matchName === "ADBE Effect Parade")
							return {
								numProperties: row.effectTypes.length,
								property: (n: number) => ({
									matchName: row.effectTypes[n - 1],
								}),
							};
						expect(matchName).toBe("ADBE Transform Group");
						return {
							property: (name: string) => {
								expect(name).toBe("ADBE Opacity");
								return {
									numKeys: 0,
									value: row.opacity,
									expression: "",
									expressionEnabled: false,
								};
							},
						};
					},
				};
			},
		};
		const result = runInNewContext(
			script,
			{
				app: { version: comp.ae, project: { activeItem } },
				$: { os: comp.os },
			},
			{ timeout: 1000 },
		);
		const readback = { ...JSON.parse(result), state, session, build };
		expect(readback).toEqual(record);
		return readback;
	};
	verifyPreset(
		"fixtureEffect",
		capture(before),
		capture(applied),
		capture(reopened),
		capture(undo),
	);
});

test("match both placements, exactly one effect on each target, reopening and Undo", () => {
	fixture().verify();
	const corrupt: ((f: ReturnType<typeof fixture>) => void)[] = [
		(f) => (f.before.state.tiles[1].placement = "a"),
		(f) => (f.before.state.tiles[1].y = 51),
		(f) => f.applied.layers[0].effects++,
		(f) => (f.applied.layers[0].effectTypes[0] = "other"),
		(f) => f.applied.layers[1].opacity++,
		(f) => f.reopened.layers[2].effects++,
		(f) => f.undo.layers[2].effects++,
		(f) => (f.undo.build = "other"),
		(f) => (f.applied.state.pending = true),
	];
	for (const change of corrupt) {
		const run = fixture();
		change(run);
		expect(run.verify).toThrow();
	}
});

test("missing files and no selection require an explanation and intact observations", () => {
	const { before } = fixture();
	const missing = structuredClone(before);
	for (const tile of missing.state.tiles)
		tile.unavailable = "Restore the missing preset and reload.";
	verifyRejection("missing", before, missing);
	missing.layers[1].effects++;
	expect(() => verifyRejection("missing", before, missing)).toThrow();
	for (const layer of before.layers) layer.selected = false;
	const empty = structuredClone(before);
	expect(() => verifyRejection("empty", before, empty)).toThrow();
	empty.state.status = "Open a composition and select layers.";
	verifyRejection("empty", before, empty);
	empty.state.session = "another-session";
	expect(() => verifyRejection("empty", before, empty)).toThrow();
});
