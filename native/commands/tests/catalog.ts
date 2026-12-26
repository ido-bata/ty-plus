import { resolveCatalogAssetLayout } from "../../../src/management/online/catalog/download/detection";

type Detail = Omit<
	Parameters<typeof resolveCatalogAssetLayout>[0],
	"presetId"
> & { contentId: string };

const cases: Detail[] = await Bun.stdin.json();
const layouts = cases.map(({ contentId, revision, files }) => {
	const result = resolveCatalogAssetLayout({
		presetId: contentId,
		revision,
		files,
	});
	if (!result.ok) return null;
	const { destinationDir, expected, presetType } = result.layout;
	return {
		presetId: contentId,
		presetType,
		expected,
		destination: `${destinationDir}/${expected.fileName}`,
	};
});

await Bun.write(Bun.stdout, JSON.stringify(layouts));
