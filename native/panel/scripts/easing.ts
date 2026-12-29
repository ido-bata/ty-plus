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
	segments: EaseSegment[];
	reason: string;
}
interface EaseResult {
	outcome: "unchanged" | "applied" | "partial" | "unknown";
	message: string;
}
interface ValuesRead {
	stream: string;
	times: number[];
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

function easePropertyPath(p: Property): string {
	// Indexed children have no durable ID across reorder or replacement.
	var path = p.matchName;
	if (!path) throw Error("Cannot identify this property.");
	for (var depth = 1; depth < p.propertyDepth; depth++) {
		var group = p.propertyGroup(depth);
		if (group.propertyType === PropertyType.INDEXED_GROUP || !group.matchName)
			throw Error("Cannot identify this indexed property reliably.");
		path = [group.matchName, path].join("/");
	}
	return path;
}

function easeInterval(
	p: OneDProperty,
	path: string,
	k1: number,
	k2: number,
): EaseSegment {
	var first = readEaseKey(p, k1);
	var last = readEaseKey(p, k2);
	var duration = last.time - first.time;
	if (
		!(duration > 0) ||
		!isEaseNumber(duration) ||
		first.value === last.value ||
		!isEaseNumber(last.value - first.value)
	)
		throw Error("Keys need different times and values.");
	var samples: number[] = [];
	for (var i = 1; i <= 3; i++) {
		var sample = p.valueAtTime(first.time + (duration * i) / 4, true);
		if (!isEaseNumber(sample)) throw Error("Cannot sample this curve.");
		samples.push(sample);
	}
	return { stream: path, first: first, last: last, samples: samples };
}

// Selected keys must form runs of adjacent key indices. Every consecutive
// selected pair becomes one interval; a gap rejects the whole read instead of
// silently shrinking the target set.
function easeSegments(p: OneDProperty): EaseSegment[] {
	var keys = p.selectedKeys;
	if (!keys || keys.length < 2)
		throw Error("Select at least two adjacent keys.");
	var sorted: number[] = [];
	for (var i = 0; i < keys.length; i++) sorted.push(Number(keys[i]));
	sorted.sort(function (a, b) {
		return a - b;
	});
	var path = easePropertyPath(p);
	var segments: EaseSegment[] = [];
	for (var j = 0; j < sorted.length - 1; j++) {
		var a = sorted[j];
		var b = sorted[j + 1];
		if (b !== a + 1)
			throw Error("Select consecutive adjacent keys on this property.");
		segments.push(easeInterval(p, path, a, b));
	}
	return segments;
}

export function readEasing(compId: number, layerId: number): EaseRead {
	try {
		return {
			segments: easeSegments(selectedEasingProperty(compId, layerId)),
			reason: "",
		};
	} catch (error) {
		return { segments: [], reason: String(error) };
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

function equalEaseSegments(a: EaseSegment[], b: EaseSegment[]): boolean {
	if (a.length !== b.length) return false;
	for (var i = 0; i < a.length; i++)
		if (!equalEaseSnapshot(a[i], b[i])) return false;
	return true;
}

function validLabel(label: number): boolean {
	return (
		isEaseNumber(label) &&
		label === Math.floor(label) &&
		label >= 0 &&
		label <= 16
	);
}

function readLabels(p: OneDProperty, first: number, count: number): number[] {
	var labels: number[] = [];
	for (var i = 0; i < count; i++) {
		var label = p.keyLabel(first + i);
		if (!validLabel(label)) throw Error("Cannot verify key labels.");
		labels.push(label);
	}
	return labels;
}

// The caller owns a single undo group. Never resolve a key by nearest time.
// outgoing[i]/incoming[i] apply to expected[i]; every interval is verified
// before any write, and the whole read is checked again afterwards.
export function applyEasing(
	compId: number,
	layerId: number,
	expected: EaseSegment[],
	outgoing: EaseSide[],
	incoming: EaseSide[],
	samples: number[],
	labelColor: number,
): EaseResult {
	var count = expected.length;
	if (
		count === 0 ||
		outgoing.length !== count ||
		incoming.length !== count ||
		samples.length !== 3 ||
		!isEaseNumber(samples[0]) ||
		!isEaseNumber(samples[1]) ||
		!isEaseNumber(samples[2]) ||
		!validLabel(labelColor)
	)
		return { outcome: "unchanged", message: "Nothing to apply." };
	var p: OneDProperty;
	var before: EaseSegment[];
	var innerOut: [KeyframeEase][];
	var innerIn: [KeyframeEase][];
	var firstOuterIn: [KeyframeEase] | null = null;
	var lastOuterOut: [KeyframeEase] | null = null;
	var labelsBefore: number[] = [];
	try {
		p = selectedEasingProperty(compId, layerId);
		before = easeSegments(p);
		if (!equalEaseSegments(before, expected))
			return {
				outcome: "unchanged",
				message: "The intervals changed. Preview again.",
			};
		innerOut = [];
		innerIn = [];
		for (var i = 0; i < count; i++) {
			innerOut.push(writableEase(p, outgoing[i]));
			innerIn.push(writableEase(p, incoming[i]));
		}
		// Endpoint outer sides are preserved. Interior keys belong to two
		// intervals, so their outer side is the neighbor's inner ease instead.
		firstOuterIn = writableEase(p, before[0].first.incoming);
		lastOuterOut = writableEase(p, before[count - 1].last.outgoing);
		if (labelColor > 0)
			labelsBefore = readLabels(p, before[0].first.index, count + 1);
	} catch (error) {
		return { outcome: "unchanged", message: String(error) };
	}
	var interrupted = false;
	try {
		var first = before[0].first;
		p.setTemporalEaseAtKey(
			first.index,
			firstOuterIn as [KeyframeEase],
			innerOut[0],
		);
		p.setInterpolationTypeAtKey(
			first.index,
			easeKind(first.incoming),
			easeKind(outgoing[0]),
		);
		if (labelColor > 0) p.setLabelAtKey(first.index, labelColor);
		for (var s = 0; s < count; s++) {
			var b = before[s].last;
			var bOut =
				s < count - 1 ? innerOut[s + 1] : (lastOuterOut as [KeyframeEase]);
			var bOutKind =
				s < count - 1 ? easeKind(outgoing[s + 1]) : easeKind(b.outgoing);
			p.setTemporalEaseAtKey(b.index, innerIn[s], bOut);
			p.setInterpolationTypeAtKey(b.index, easeKind(incoming[s]), bOutKind);
			if (labelColor > 0) p.setLabelAtKey(b.index, labelColor);
		}
	} catch {
		interrupted = true;
	}
	var after: EaseSegment[];
	var labelsAfter: number[] = [];
	try {
		var destination = selectedEasingProperty(compId, layerId);
		after = easeSegments(destination);
		if (after.length !== count) throw Error("The interval count changed.");
		for (var r = 0; r < count; r++) {
			if (
				after[r].stream !== before[r].stream ||
				!equalEaseKey(after[r].first, before[r].first) ||
				!equalEaseKey(after[r].last, before[r].last)
			)
				throw Error("The keys changed.");
		}
		if (labelColor > 0)
			labelsAfter = readLabels(destination, after[0].first.index, count + 1);
	} catch {
		return {
			outcome: "unknown",
			message: "Cannot verify the result. Check the keys in AE.",
		};
	}
	var applied = 0;
	var unchangedCount = 0;
	for (var v = 0; v < count; v++) {
		var segment = after[v];
		var innerInSide = segment.first.incoming;
		var innerOutSide = segment.last.outgoing;
		var firstInOk =
			v > 0
				? appliedEaseSide(innerInSide, incoming[v - 1])
				: equalEaseSide(innerInSide, before[v].first.incoming);
		var lastOutOk =
			v < count - 1
				? appliedEaseSide(innerOutSide, outgoing[v + 1])
				: equalEaseSide(innerOutSide, before[v].last.outgoing);
		if (
			!interrupted &&
			(labelColor === 0 ||
				(labelsAfter[v] === labelColor && labelsAfter[v + 1] === labelColor)) &&
			firstInOk &&
			lastOutOk &&
			appliedEaseSide(segment.first.outgoing, outgoing[v]) &&
			appliedEaseSide(segment.last.incoming, incoming[v]) &&
			samplesMatch(segment, samples)
		)
			applied++;
		else if (
			equalEaseSnapshot(segment, before[v]) &&
			(labelColor === 0 ||
				(labelsAfter[v] === labelsBefore[v] &&
					labelsAfter[v + 1] === labelsBefore[v + 1]))
		)
			unchangedCount++;
	}
	if (!interrupted && applied === count)
		return {
			outcome: "applied",
			message:
				"Easing applied to " +
				count +
				" intervals. Every key and sample verified.",
		};
	if (unchangedCount === count)
		return { outcome: "unchanged", message: "The intervals did not change." };
	return {
		outcome: "partial",
		message:
			"Unexpected change on " +
			(count - unchangedCount) +
			" of " +
			count +
			" intervals. Inspect or Undo in AE.",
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

function valueSnapshot(p: OneDProperty): ValuesRead {
	var times: number[] = [];
	for (var i = 1; i <= p.numKeys; i++) {
		var t = p.keyTime(i);
		if (!isEaseNumber(t)) throw Error("Invalid key time.");
		times.push(t);
	}
	return {
		stream: easePropertyPath(p),
		times: times,
		values: readKeyValues(p),
		reason: "",
	};
}

// The caller owns a single undo group. Values cover every key of the one
// selected property, matching the CEP clipboard contract.
export function captureKeyframeValues(
	compId: number,
	layerId: number,
): ValuesRead {
	try {
		var p = selectedEasingProperty(compId, layerId);
		return valueSnapshot(p);
	} catch (error) {
		return { stream: "", times: [], values: [], reason: String(error) };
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

function sameKeyLayout(a: ValuesRead, b: ValuesRead): boolean {
	if (
		!b ||
		!a.stream ||
		a.stream !== b.stream ||
		a.reason !== "" ||
		b.reason !== "" ||
		!isList(b.times) ||
		!isList(b.values) ||
		a.times.length !== a.values.length ||
		a.times.length !== b.times.length ||
		a.values.length !== b.values.length
	)
		return false;
	for (var i = 0; i < a.times.length; i++) {
		if (a.times[i] !== b.times[i]) return false;
	}
	return true;
}

function sameDestination(current: ValuesRead, expected: ValuesRead): boolean {
	return (
		sameKeyLayout(current, expected) &&
		validValuesInput(expected.values) &&
		sameValues(current.values, expected.values, current.values.length)
	);
}

// Writes values[i] to key i + 1 for as many leading keys as both sides have.
// Extra captured values are ignored; a short capture leaves later keys alone.
// The caller owns a single undo group. Never resolve a key by nearest time.
export function pasteKeyframeValues(
	compId: number,
	layerId: number,
	values: number[][],
	expected: ValuesRead,
): ValuesResult {
	if (!validValuesInput(values))
		return { outcome: "unchanged", message: "No key values to paste." };
	var p: OneDProperty;
	var current: ValuesRead;
	try {
		p = selectedEasingProperty(compId, layerId);
		current = valueSnapshot(p);
	} catch (error) {
		return { outcome: "unchanged", message: String(error) };
	}
	var count = Math.min(current.values.length, values.length);
	if (count === 0)
		return { outcome: "unchanged", message: "The property has no keys." };
	if (!sameDestination(current, expected))
		return {
			outcome: "unchanged",
			message:
				"The selected property or keys changed. Review the destination again.",
		};
	var before = current.values;
	var intended = values.slice(0, count).concat(before.slice(count));
	var interrupted = false;
	try {
		for (var i = 0; i < count; i++) {
			p.setValueAtKey(i + 1, intended[i][0]);
		}
	} catch {
		interrupted = true;
	}
	var result: ValuesRead;
	try {
		result = valueSnapshot(p);
	} catch {
		return {
			outcome: "unknown",
			message: "Cannot verify the result. Check the keys in AE.",
		};
	}
	if (!sameKeyLayout(result, current))
		return {
			outcome: "unknown",
			message: "Cannot verify the result. Check the keys in AE.",
		};
	if (sameValues(result.values, before, before.length))
		return { outcome: "unchanged", message: "The keys did not change." };
	if (!interrupted && sameValues(result.values, intended, intended.length))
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
