// catalog-smoke-content — original test content authored for the ty-plus
// R1 catalog delivery pipeline (#984/#989). Creates a minimal composition
// so a deploy's end-to-end fetch can verify real, hash-pinned bytes.
// Original work, MIT licensed, safe to publish on the preview Worker.
/* oxlint-disable no-var -- ExtendScript uses ECMAScript 3. */

(function createSmokeComp() {
	var comp = app.project.items.addComp(
		"ty-plus catalog smoke",
		320,
		180,
		1,
		2,
		30,
	);
	comp.layers.addText("catalog smoke");
	return comp;
})();
