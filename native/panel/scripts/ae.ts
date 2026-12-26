function applySelected(comp: CompItem, file: File): string {
	if (!file.exists) return "Restore the missing preset and retry.";
	app.beginUndoGroup("Ty Plus Animation");
	try {
		comp.selectedLayers[0].applyPreset(file);
		return "Preset applied.";
	} catch (error) {
		return (
			"Apply failed. Check for partial changes before retrying. " +
			String(error)
		);
	} finally {
		app.endUndoGroup();
	}
}

export function applyAnimation(path: string): string {
	if (
		!app.project ||
		!(app.project.activeItem instanceof CompItem) ||
		!app.project.activeItem.selectedLayers.length
	)
		return "Select a layer and retry.";
	return applySelected(app.project.activeItem, new File(path));
}
