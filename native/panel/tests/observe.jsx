// oxlint-disable no-var -- After Effects evaluates this file directly as ES3 ExtendScript.
(function () {
	var comp = app.project.activeItem;
	var layers = [];
	function interpolation(kind) {
		if (kind === KeyframeInterpolationType.LINEAR) return "LINEAR";
		if (kind === KeyframeInterpolationType.BEZIER) return "BEZIER";
		if (kind === KeyframeInterpolationType.HOLD) return "HOLD";
		throw Error("Unknown interpolation");
	}
	function ease(side) {
		return { speed: side[0].speed, influence: side[0].influence };
	}
	for (var i = 1; i <= comp.numLayers; i++) {
		var layer = comp.layer(i);
		var opacity = layer
			.property("ADBE Transform Group")
			.property("ADBE Opacity");
		var effects = layer.property("ADBE Effect Parade");
		var effectTypes = [];
		for (var e = 1; e <= effects.numProperties; e++)
			effectTypes.push(effects.property(e).matchName);
		var keys = [];
		for (var k = 1; k <= opacity.numKeys; k++) {
			var samples = [];
			if (k < opacity.numKeys) {
				var start = opacity.keyTime(k);
				var duration = opacity.keyTime(k + 1) - start;
				for (var j = 1; j < 4; j++) {
					samples.push(opacity.valueAtTime(start + (duration * j) / 4, true));
				}
			}
			keys.push({
				samples: samples,
				time: opacity.keyTime(k),
				value: opacity.keyValue(k),
				incoming: interpolation(opacity.keyInInterpolationType(k)),
				outgoing: interpolation(opacity.keyOutInterpolationType(k)),
				inEase: ease(opacity.keyInTemporalEase(k)),
				outEase: ease(opacity.keyOutTemporalEase(k)),
				auto: opacity.keyTemporalAutoBezier(k),
				continuous: opacity.keyTemporalContinuous(k),
				selected: opacity.keySelected(k),
			});
		}
		layers.push({
			id: layer.id,
			renamed: layer.name === "Recalled " + layer.id,
			index: layer.index,
			inPoint: layer.inPoint,
			outPoint: layer.outPoint,
			selected: layer.selected,
			locked: layer.locked,
			expression: opacity.expression !== "" || opacity.expressionEnabled,
			effects: effects.numProperties,
			effectTypes: effectTypes,
			opacity: opacity.value,
			keys: keys,
		});
	}
	return JSON.stringify({
		ae: app.version,
		os: $.os,
		comp: comp.id,
		fps: comp.frameRate,
		layers: layers,
	});
})();
