// This client never starts AE or generates OS input. Only run on an admitted fixture.

import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const trigger = process.env.AE_E2E_TRIGGER;
const build = process.env.TY_PLUS_TEST_BUILD;
const session = process.env.TY_PLUS_TEST_SESSION;
assert(
	trigger &&
		isAbsolute(trigger) &&
		build &&
		/^[a-zA-Z0-9-]{16,}$/.test(session ?? ""),
);
const marker = `ready io.github.ido-bata.ty-plus-dev 0.1.0 ${build}`;
const result = `${trigger}.result`;
let offset = existsSync(result) ? statSync(result).size : 0;
async function request(command) {
	assert.equal(readFileSync(`${trigger}.ready`, "utf8").trim(), marker);
	writeFileSync(trigger, `${command}\n`);
	const end = Date.now() + 5000;
	while (Date.now() < end) {
		await delay(100);
		if (!existsSync(result)) continue;
		const contents = readFileSync(result);
		const line = contents.subarray(offset).toString();
		if (!line.endsWith("\n")) continue;
		offset = contents.length;
		assert.match(line.trim(), /^ok [^\n]+$/);
		const reply = JSON.parse(line.slice(3));
		assert.equal(reply.session, session, "Different AE test session");
		return reply;
	}
	throw Error("Panel did not respond.");
}

const state = await request("state");
assert.equal(state.pending, false);
const mode = process.argv[2];
if (mode) {
	assert(["record", "preview", "ffx"].includes(mode));
	assert.equal(state.editing?.busy, false);
	const observation = await request("invoke observe");
	const record = { ...observation, build };
	if (mode !== "record") record.state = state;
	console.log(JSON.stringify(record));
	process.exit(0);
}
assert.equal(state.tiles.length, 2);
const [first, second] = state.tiles;
assert(first.w > 0 && first.h > 0 && second.w > 0 && second.h > 0);
assert.equal(first.preset, second.preset);
assert.notEqual(first.placement, second.placement);
assert(first.y < second.y || (first.y === second.y && first.x < second.x));
const { layers: before } = await request("invoke observe");
assert.equal(before.length, 3);
assert.equal(before.filter((layer) => layer.selected).length, 2);
console.log(JSON.stringify({ session, build, state, before }));
// A qualified operator double-clicks one tile in the actual dock. The fixture adds
// exactly one effect. CPUI's synthetic single click cannot establish a double click.
const end = Date.now() + 45000;
let changed = false;
while (Date.now() < end) {
	await delay(400);
	const { layers: after } = await request("invoke observe");
	assert.equal(after.length, before.length);
	if (JSON.stringify(before) === JSON.stringify(after)) continue;
	for (const [i, layer] of before.entries()) {
		const types = after[i].effectTypes;
		assert.equal(types.length, layer.effects + Number(layer.selected));
		assert.deepEqual(types.slice(0, layer.effects), layer.effectTypes);
		assert.deepEqual(after[i], {
			...layer,
			effectTypes: types,
			effects: layer.effects + Number(layer.selected),
		});
	}
	console.log(JSON.stringify({ after }));
	changed = true;
	break;
}
assert(changed, "No matching effect application observed.");
