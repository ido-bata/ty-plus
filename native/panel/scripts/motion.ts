// aepic 0.2.0 cannot report expression state or confirm incoming interpolation.
// Remove this read-only adapter when the typed stream API provides both.
type MotionStream = {
	supported: boolean;
	expression: boolean;
	linear: boolean;
};

function inspectOpacity(stream: OneDProperty): MotionStream {
	return {
		supported:
			stream.propertyValueType === PropertyValueType.OneD &&
			stream.canVaryOverTime &&
			stream.isInterpolationTypeValid(KeyframeInterpolationType.LINEAR),
		expression: stream.expressionEnabled || stream.expression !== "",
		linear:
			stream.numKeys === 2 &&
			stream.keyInInterpolationType(1) === KeyframeInterpolationType.LINEAR &&
			stream.keyOutInterpolationType(1) === KeyframeInterpolationType.LINEAR &&
			stream.keyInInterpolationType(2) === KeyframeInterpolationType.LINEAR &&
			stream.keyOutInterpolationType(2) === KeyframeInterpolationType.LINEAR,
	};
}

function inspectMotionLayer(layer: Layer, id: number): MotionStream | null {
	if (layer.id !== id || !layer.selected) return null;
	if (!layer.hasVideo || !layer.opacity)
		return { supported: false, expression: false, linear: false };
	return inspectOpacity(layer.opacity);
}

export function motionStream(
	composition: number,
	id: number,
	index: number,
): MotionStream | null {
	if (
		!app.project ||
		!(app.project.activeItem instanceof CompItem) ||
		app.project.activeItem.id !== composition
	)
		return null;
	return inspectMotionLayer(app.project.activeItem.layer(index + 1), id);
}
