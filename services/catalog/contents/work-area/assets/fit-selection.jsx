/*
MIT License

Copyright (c) 2026 361do_sleep

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

/* oxlint-disable no-var -- ExtendScript uses ECMAScript 3. */
(function fitWorkArea() {
	var project = app.project;
	var comp = project ? project.activeItem : null;
	if (!(comp instanceof CompItem) || comp.selectedLayers.length === 0) {
		alert("Open a composition and select at least one layer.");
		return;
	}

	var layers = comp.selectedLayers;
	var start = comp.duration;
	var end = 0;
	for (var index = 0; index < layers.length; index++) {
		var layer = layers[index];
		var inPoint = Math.max(0, Math.min(layer.inPoint, layer.outPoint));
		var outPoint = Math.max(layer.inPoint, layer.outPoint);
		outPoint = Math.min(comp.duration, outPoint);
		if (inPoint < outPoint) {
			start = Math.min(start, inPoint);
			end = Math.max(end, outPoint);
		}
	}
	if (end <= start) {
		alert("The selected layers do not overlap the composition.");
		return;
	}

	var frameDuration = comp.frameDuration;
	var startFrame = Math.floor(start / frameDuration);
	var endFrame = Math.ceil(end / frameDuration);
	start = startFrame * frameDuration;
	end = Math.min(comp.duration, endFrame * frameDuration);
	var duration = end - start;

	app.beginUndoGroup("Work Area from Selection");
	try {
		// Keep the interim work area within the composition.
		if (start > comp.workAreaStart) {
			comp.workAreaDuration = duration;
			comp.workAreaStart = start;
		} else {
			comp.workAreaStart = start;
			comp.workAreaDuration = duration;
		}
	} finally {
		app.endUndoGroup();
	}
})();
