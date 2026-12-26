// oxlint-disable no-var -- After Effects evaluates this file directly as ES3 ExtendScript.
(function () {
    var comp = app.project.activeItem;
    var layers = [];
    for (var i = 1; i <= comp.numLayers; i++) {
        var layer = comp.layer(i);
        var opacity = layer.property("ADBE Transform Group").property("ADBE Opacity");
        var effects = layer.property("ADBE Effect Parade");
        var keys = [];
        for (var k = 1; k <= opacity.numKeys; k++) {
            keys.push({
                time: opacity.keyTime(k), value: opacity.keyValue(k),
                incoming: String(opacity.keyInInterpolationType(k)),
                outgoing: String(opacity.keyOutInterpolationType(k)),
                selected: opacity.keySelected(k)
            });
        }
        layers.push({ id: layer.id, selected: layer.selected, effects: effects.numProperties,
            opacity: opacity.value, keys: keys });
    }
    return JSON.stringify(layers);
})()
