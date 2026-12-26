import { expect, test } from "bun:test";
import { alignTime, canAlignTime } from "../scripts/alignment";

test("slide moves the source and keys together, trim only changes OUT", () => {
	class Layer {
		selected = true;
		locked = false;
		stretch = 100;
		private offset = 0;
		writes = 0;
		key = 2;
		fail = false;
		constructor(
			public id: number,
			public inPoint: number,
			public outPoint: number,
		) {}
		get startTime() {
			return this.offset;
		}
		set startTime(next: number) {
			if (this.fail) throw Error("host refused");
			const delta = next - this.offset;
			this.writes++;
			this.offset = next;
			this.inPoint += delta;
			this.outPoint += delta;
			this.key += delta;
		}
	}
	const a = new Layer(42, 1, 5);
	const b = new Layer(8, 2, 7);
	const other = new Layer(31, 0, 5);
	other.selected = false;
	class Comp {
		id = 2;
		duration = 10;
		selectedLayers = [b, a];
		layer(index: number) {
			return [a, b, other][index - 1];
		}
	}
	const changes = [
		{ id: 42, index: 0, start: 1, end: 5, next: 1, until: 5 },
		{ id: 8, index: 1, start: 2, end: 7, next: 1, until: 6 },
	];
	const before = Object.getOwnPropertyDescriptors(globalThis);
	try {
		Object.assign(globalThis, {
			CompItem: Comp,
			app: { project: { activeItem: new Comp() } },
		});
		b.locked = true;
		expect(canAlignTime(2, 8, 1)).toBe(false);
		expect(alignTime(2, changes, false)).toBe("changed");
		expect(a.writes + b.writes).toBe(0);
		b.locked = false;
		b.stretch = 50;
		expect(canAlignTime(2, 8, 1)).toBe(false);
		expect(alignTime(2, changes, false)).toBe("changed");
		b.stretch = 100;
		expect(canAlignTime(2, 8, 1)).toBe(true);
		expect(alignTime(2, [changes[0], { ...changes[1], next: 0 }], false)).toBe(
			"changed",
		);
		expect(
			alignTime(
				2,
				[changes[0], { ...changes[1], next: 2, until: Number.NaN }],
				true,
			),
		).toBe("changed");
		expect(alignTime(2, [changes[0], changes[0]], false)).toBe("changed");
		expect(a.writes + b.writes).toBe(0);
		expect(alignTime(2, changes, false)).toBe("applied");
		expect([b.startTime, b.inPoint, b.outPoint, b.key, b.writes]).toEqual([
			-1, 1, 6, 1, 1,
		]);
		expect(alignTime(2, changes, false)).toBe("changed");
		const trim = [changes[0], { ...changes[1], start: 1, end: 6, until: 5 }];
		expect(alignTime(2, trim, true)).toBe("applied");
		expect([b.startTime, b.inPoint, b.outPoint, b.key, b.writes]).toEqual([
			-1, 1, 5, 1, 1,
		]);
		expect(a.writes + other.writes).toBe(0);
		b.fail = true;
		expect(
			alignTime(
				2,
				trim.map((row) => ({ ...row, start: 1, end: 5, next: 2, until: 6 })),
				false,
			),
		).toBe("partial");
		expect(a.writes).toBe(1);
	} finally {
		for (const key of ["CompItem", "app"]) {
			if (before[key]) Object.defineProperty(globalThis, key, before[key]);
			else Reflect.deleteProperty(globalThis, key);
		}
	}
});
