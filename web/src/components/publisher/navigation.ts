export type View =
	| "packages"
	| "manage"
	| "new"
	| "upload"
	| "introduce"
	| "author";

export type Destination =
	| { view: "manage"; packageId: string }
	| { view: Exclude<View, "manage">; packageId?: never };

export function destination(raw: Record<string, unknown>): Destination {
	const { view, packageId } = raw;
	if (view === "manage" && typeof packageId === "string" && packageId) {
		return { view, packageId };
	}
	if (
		view === "new" ||
		view === "upload" ||
		view === "introduce" ||
		view === "author"
	) {
		return { view };
	}
	return { view: "packages" };
}
