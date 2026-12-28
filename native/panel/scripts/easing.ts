// oxlint-disable no-var -- aepic emits ES3 ExtendScript and cannot transpile block-scoped declarations.
interface EaseSide {
	kind: "linear" | "bezier";
	speed: number;
	influence: number;
}
interface EaseKey {
	index: number;
	time: number;
	value: number;
	incoming: EaseSide;
	outgoing: EaseSide;
}
interface EaseSegment {
	stream: string;
	first: EaseKey;
	last: EaseKey;
	samples: number[];
}
interface EaseRead {
	segment: EaseSegment | null;
	reason: string;
}
interface EaseResult {
	outcome: "unchanged" | "applied" | "partial" | "unknown";
	message: string;
}
interface ValuesRead {
	values: number[][];
	reason: string;
}
interface ValuesResult {
	outcome: "unchanged" | "applied" | "partial" | "unknown";
	message: string;
}
interface LabelNamesRead {
	names: (string | null)[];
	reason: string;
}

function selectedEasingProperty(compId: number, layerId: number): OneDProperty {
	if (!app.project) throw Error("Open a project.");
	var comp = app.project.activeItem;
	if (!(comp instanceof CompItem) || comp.id !== compId)
		throw Error("Return to the selected composition.");
	var layers = comp.selectedLayers;
	if (layers.length !== 1 || layers[0].id !== layerId || layers[0].locked)
		throw Error("Select one unlocked layer.");
	var selected = layers[0].selectedProperties;
	if (selected.length !== 1 || !(selected[0] instanceof Property))
		throw Error("Select two adjacent keys on just one property.");
	var p = selected[0];
	if (p.isSeparationFollower || p.isSeparationLeader || p.isSpatial)
		throw Error("Spatial and separated properties cannot be transferred.");
	if (p.propertyValueType !== PropertyValueType.OneD || p.isDropdownEffect)
		throw Error("Select a one-dimensional numeric property.");
	if (p.expressionEnabled || p.expression)
		throw Error("Properties with expressions cannot be transferred.");
	return p as OneDProperty;
}

function isEaseNumber(value: number): boolean {
	return typeof value === "number" && Math.abs(value) <= Number.MAX_VALUE;
}

function readEaseSide(
	kind: KeyframeInterpolationType,
	eases: KeyframeEase[],
): EaseSide {
	if (
		kind !== KeyframeInterpolationType.LINEAR &&
		kind !== KeyframeInterpolationType.BEZIER
	)
		throw Error("Hold interpolation cannot be transferred.");
	if (
		eases.length !== 1 ||
		!isEaseNumber(eases[0].speed) ||
		!(eases[0].influence >= 0.1 && eases[0].influence <= 100)
	)
		throw Error("Unsupported temporal ease.");
	return {
		kind: kind === KeyframeInterpolationType.LINEAR ? "linear" : "bezier",
		speed: eases[0].speed,
		influence: eases[0].influence,
	};
}

function readEaseKey(p: OneDProperty, index: number): EaseKey {
	if (p.keyTemporalContinuous(index) || p.keyTemporalAutoBezier(index))
		throw Error("Continuous or Auto Bezier keys can change the outer curve.");
	return {
		index: index,
		time: p.keyTime(index),
		value: p.keyValue(index),
		incoming: readEaseSide(
			p.keyInInterpolationType(index),
			p.keyInTemporalEase(index),
		),
		outgoing: readEaseSide(
			p.keyOutInterpolationType(index),
			p.keyOutTemporalEase(index),
		),
	};
}

function easeSnapshot(p: OneDProperty): EaseSegment {
	var keys = p.selectedKeys;
	if (keys.length !== 2 || Math.abs(keys[0] - keys[1]) !== 1)
		throw Error("Select exactly two adjacent keys.");
	// Indexed children have no durable ID across reorder or replacement.
	var path = p.matchName;
	if (!path) throw Error("Cannot identify this property.");
	for (var depth = 1; depth < p.propertyDepth; depth++) {
		var group = p.propertyGroup(depth);
		if (group.propertyType === PropertyType.INDEXED_GROUP || !group.matchName)
			throw Error("Cannot identify this indexed property reliably.");
		path = [group.matchName, path].join("/");
	}
	var first = readEaseKey(p, Math.min(keys[0], keys[1]));
	var last = readEaseKey(p, Math.max(keys[0], keys[1]));
	var duration = last.time - first.time;
	if (
		!(duration > 0) ||
		!isEaseNumber(duration) ||
		first.value === last.value ||
		!isEaseNumber(last.value - first.value)
	)
		throw Error("Select keys with different times and values.");
	var samples: number[] = [];
	for (var i = 1; i <= 3; i++) {
		var sample = p.valueAtTime(first.time + (duration * i) / 4, true);
		if (!isEaseNumber(sample)) throw Error("Cannot sample this curve.");
		samples.push(sample);
	}
	return { stream: path, first: first, last: last, samples: samples };
}

export function readEasing(compId: number, layerId: number): EaseRead {
	try {
		return {
			segment: easeSnapshot(selectedEasingProperty(compId, layerId)),
			reason: "",
		};
	} catch (error) {
		return { segment: null, reason: String(error) };
	}
}

function equalEaseSide(a: EaseSide, b: EaseSide): boolean {
	return (
		a.kind === b.kind && a.speed === b.speed && a.influence === b.influence
	);
}

function equalEaseKey(a: EaseKey, b: EaseKey): boolean {
	return a.index === b.index && a.time === b.time && a.value === b.value;
}

function equalEaseInterval(a: EaseSegment, b: EaseSegment): boolean {
	return (
		a.stream === b.stream &&
		equalEaseKey(a.first, b.first) &&
		equalEaseKey(a.last, b.last) &&
		equalEaseSide(a.first.incoming, b.first.incoming) &&
		equalEaseSide(a.last.outgoing, b.last.outgoing)
	);
}

function equalEaseSnapshot(a: EaseSegment, b: EaseSegment): boolean {
	if (
		!equalEaseInterval(a, b) ||
		!equalEaseSide(a.first.outgoing, b.first.outgoing) ||
		!equalEaseSide(a.last.incoming, b.last.incoming)
	)
		return false;
	for (var i = 0; i < 3; i++) if (a.samples[i] !== b.samples[i]) return false;
	return true;
}

function easeKind(side: EaseSide): KeyframeInterpolationType {
	return side.kind === "linear"
		? KeyframeInterpolationType.LINEAR
		: KeyframeInterpolationType.BEZIER;
}

function writableEase(p: OneDProperty, side: EaseSide): [KeyframeEase] {
	if (
		(side.kind !== "linear" && side.kind !== "bezier") ||
		!p.isInterpolationTypeValid(easeKind(side)) ||
		!isEaseNumber(side.speed) ||
		!(side.influence >= 0.1 && side.influence <= 100)
	)
		throw Error("The target does not support this interpolation.");
	return [new KeyframeEase(side.speed, side.influence)];
}

function appliedEaseSide(a: EaseSide, b: EaseSide): boolean {
	return (
		a.kind === b.kind &&
		(a.kind === "linear" ||
			(Math.abs(a.speed - b.speed) <= 1e-6 * Math.max(1, Math.abs(b.speed)) &&
				Math.abs(a.influence - b.influence) <= 1e-5))
	);
}

function samplesMatch(after: EaseSegment, expected: number[]): boolean {
	for (var i = 0; i < 3; i++) {
		var actual =
			(after.samples[i] - after.first.value) /
			(after.last.value - after.first.value);
		if (!(Math.abs(actual - expected[i]) <= 1e-5)) return false;
	}
	return true;
}

// The caller owns a single undo group. Never resolve a key by nearest time.
export function applyEasing(
	compId: number,
	layerId: number,
	expected: EaseSegment,
	outgoing: EaseSide,
	incoming: EaseSide,
	samples: number[],
	labelColor: number,
): EaseResult {
	try {
		var p = selectedEasingProperty(compId, layerId);
		var before = easeSnapshot(p);
		if (!equalEaseSnapshot(before, expected))
			return {
				outcome: "unchanged",
				message: "The interval changed. Preview again.",
			};
		if (
			samples.length !== 3 ||
			!isEaseNumber(samples[0]) ||
			!isEaseNumber(samples[1]) ||
			!isEaseNumber(samples[2])
		)
			throw Error("Cannot compare this curve.");
		var a = before.first;
		var b = before.last;
		var outerIn = writableEase(p, a.incoming);
		var innerOut = writableEase(p, outgoing);
		var innerIn = writableEase(p, incoming);
		var outerOut = writableEase(p, b.outgoing);
	} catch (error) {
		return { outcome: "unchanged", message: String(error) };
	}
	var interrupted = false;
	try {
		p.setTemporalEaseAtKey(a.index, outerIn, innerOut);
		p.setInterpolationTypeAtKey(
			a.index,
			easeKind(a.incoming),
			easeKind(outgoing),
		);
		p.setTemporalEaseAtKey(b.index, innerIn, outerOut);
		p.setInterpolationTypeAtKey(
			b.index,
			easeKind(incoming),
			easeKind(b.outgoing),
		);
		if (labelColor > 0) {
			p.setLabelAtKey(a.index, labelColor);
			p.setLabelAtKey(b.index, labelColor);
		}
	} catch {
		interrupted = true;
	}
	var after = readEasing(compId, layerId).segment;
	if (!after)
		return {
			outcome: "unknown",
			message: "Cannot verify the result. Check both keys in AE.",
		};
	if (
		!interrupted &&
		equalEaseInterval(after, before) &&
		appliedEaseSide(after.first.outgoing, outgoing) &&
		appliedEaseSide(after.last.incoming, incoming) &&
		samplesMatch(after, samples)
	)
		return {
			outcome: "applied",
			message: "Easing applied. Both keys and three samples verified.",
		};
	if (equalEaseSnapshot(after, before))
		return { outcome: "unchanged", message: "The interval did not change." };
	return {
		outcome: "partial",
		message:
			"Unexpected change to keys " +
			a.index +
			" and " +
			b.index +
			". Inspect or Undo in AE.",
	};
}

function readKeyValues(p: OneDProperty): number[][] {
	var values: number[][] = [];
	for (var i = 1; i <= p.numKeys; i++) {
		var v = p.keyValue(i);
		if (typeof v !== "number" || !isEaseNumber(v))
			throw Error("Cannot read a numeric key value.");
		values.push([v]);
	}
	return values;
}

// The caller owns a single undo group. Values cover every key of the one
// selected property, matching the CEP clipboard contract.
export function captureKeyframeValues(
	compId: number,
	layerId: number,
): ValuesRead {
	try {
		return {
			values: readKeyValues(selectedEasingProperty(compId, layerId)),
			reason: "",
		};
	} catch (error) {
		return { values: [], reason: String(error) };
	}
}

function isList(value: unknown): value is unknown[] {
	return Object.prototype.toString.call(value) === "[object Array]";
}

function validValuesInput(values: number[][]): boolean {
	if (!isList(values) || values.length === 0) return false;
	for (var i = 0; i < values.length; i++) {
		var entry = values[i];
		if (!isList(entry) || entry.length !== 1) return false;
		if (typeof entry[0] !== "number" || !isEaseNumber(entry[0])) return false;
	}
	return true;
}

function sameValues(a: number[][], b: number[][], count: number): boolean {
	for (var i = 0; i < count; i++) {
		if (a[i].length !== b[i].length) return false;
		for (var j = 0; j < a[i].length; j++) if (a[i][j] !== b[i][j]) return false;
	}
	return true;
}

// Writes values[i] to key i + 1 for as many leading keys as both sides have.
// Extra captured values are ignored; a short capture leaves later keys alone.
// The caller owns a single undo group. Never resolve a key by nearest time.
export function pasteKeyframeValues(
	compId: number,
	layerId: number,
	values: number[][],
): ValuesResult {
	if (!validValuesInput(values))
		return { outcome: "unchanged", message: "No key values to paste." };
	var p: OneDProperty;
	try {
		p = selectedEasingProperty(compId, layerId);
	} catch (error) {
		return { outcome: "unchanged", message: String(error) };
	}
	var count = Math.min(p.numKeys, values.length);
	if (count === 0)
		return { outcome: "unchanged", message: "The property has no keys." };
	var before: number[][];
	try {
		before = readKeyValues(p);
	} catch {
		return {
			outcome: "unknown",
			message: "Cannot read the keys before pasting.",
		};
	}
	var interrupted = false;
	try {
		for (var i = 1; i <= count; i++) {
			p.setValueAtKey(i, values[i - 1][0]);
		}
	} catch {
		interrupted = true;
	}
	var after: number[][];
	try {
		after = readKeyValues(p);
	} catch {
		return {
			outcome: "unknown",
			message: "Cannot verify the result. Check the keys in AE.",
		};
	}
	if (!interrupted && sameValues(after, before, before.length))
		return { outcome: "unchanged", message: "The keys did not change." };
	if (!interrupted && sameValues(after, values, count))
		return {
			outcome: "applied",
			message: "Key values pasted. " + count + " keys verified.",
		};
	return {
		outcome: "partial",
		message:
			"Unexpected key values after pasting " +
			count +
			" keys. Inspect or Undo in AE.",
	};
}

// AE label preference key shapes vary across versions; try each in order.
// names[i] is the display name for label index i + 1, or null when unset.
export function labelColorNames(): LabelNamesRead {
	var names: (string | null)[] = [];
	for (var i = 0; i < 16; i++) names.push(null);
	try {
		var prefs = app.preferences;
		if (!prefs || typeof prefs.getPrefAsString !== "function")
			return { names: names, reason: "" };
		var keyShapes = function (n: number): string[] {
			return [
				"Label Color - " + n,
				"Label Color " + n,
				"Label_Color_" + n,
				"LabelColor" + n,
			];
		};
		for (var n = 1; n <= 16; n++) {
			var shapes = keyShapes(n);
			for (var s = 0; s < shapes.length; s++) {
				var value = "";
				try {
					value = String(
						prefs.getPrefAsString(
							"Main Pref Section",
							shapes[s],
							PREFType.PREF_Type_MACHINE_INDEPENDENT,
						),
					);
				} catch {}
				if (value) {
					names[n - 1] = value;
					break;
				}
			}
		}
		return { names: names, reason: "" };
	} catch (error) {
		return { names: names, reason: String(error) };
	}
}
