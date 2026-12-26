import { describe, expect, it } from "vitest";

import { panelPredicate, parsePanelMenuLabels } from "./panel-bringup";
import type { SurfaceRef } from "./surfaces";

// Mirrors the shape scripts/lib/cep-bundle.ts emits: workspace panels share
// ./panel/index.html with a <Menu> label; dialogs are Modeless with an
// empty or absent menu entry.
const MANIFEST = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<ExtensionManifest Version="6.0" ExtensionBundleId="app.ty-plus.dev" ExtensionBundleVersion="0.14.0">
<ExtensionList>
    <Extension Id="app.ty-plus.dev.panel1" Version="0.14.0" />
    <Extension Id="app.ty-plus.dev.panel2" Version="0.14.0" />
    <Extension Id="app.ty-plus.dev.dialog-settings" Version="0.14.0" />
    <Extension Id="app.ty-plus.dev.dialog-background-panel" Version="0.14.0" />
</ExtensionList>
<DispatchInfoList>
    <Extension Id="app.ty-plus.dev.panel1">
      <DispatchInfo>
        <Resources>
          <MainPath>./panel/index.html</MainPath>
        </Resources>
        <Lifecycle>
          <AutoVisible>true</AutoVisible>
        </Lifecycle>
        <UI>
          <Type>Panel</Type>
          <Menu>ty-plus</Menu>
          <Geometry><Size><Width>420</Width><Height>560</Height></Size></Geometry>
        </UI>
      </DispatchInfo>
    </Extension>
    <Extension Id="app.ty-plus.dev.panel2">
      <DispatchInfo>
        <Resources>
          <MainPath>./panel/index.html</MainPath>
        </Resources>
        <Lifecycle>
          <AutoVisible>true</AutoVisible>
        </Lifecycle>
        <UI>
          <Type>Panel</Type>
          <Menu>ty-plus panel 2 &amp; more</Menu>
        </UI>
      </DispatchInfo>
    </Extension>
    <Extension Id="app.ty-plus.dev.dialog-settings">
      <DispatchInfo>
        <Resources>
          <MainPath>./dialog/dialog-settings.html</MainPath>
        </Resources>
        <Lifecycle>
          <AutoVisible>false</AutoVisible>
        </Lifecycle>
        <UI>
          <Type>Modeless</Type>
          <Menu></Menu>
        </UI>
      </DispatchInfo>
    </Extension>
    <Extension Id="app.ty-plus.dev.dialog-background-panel">
      <DispatchInfo>
        <Resources>
          <MainPath>./dialog/dialog-background-panel.html</MainPath>
        </Resources>
        <Lifecycle>
          <AutoVisible>false</AutoVisible>
        </Lifecycle>
        <UI>
          <Type>Modeless</Type>
          <Menu>Background &amp; Panel</Menu>
        </UI>
      </DispatchInfo>
    </Extension>
</DispatchInfoList>
</ExtensionManifest>
`;

describe("parsePanelMenuLabels", () => {
	it("maps panel extensionIds to their Window-menu labels", () => {
		const labels = parsePanelMenuLabels(MANIFEST);
		expect(labels.get("app.ty-plus.dev.panel1")).toBe("ty-plus");
		expect(labels.get("app.ty-plus.dev.panel2")).toBe("ty-plus panel 2 & more");
	});

	it("excludes Modeless dialogs even when they carry menu text", () => {
		const labels = parsePanelMenuLabels(MANIFEST);
		expect(labels.has("app.ty-plus.dev.dialog-settings")).toBe(false);
		// dialog-background-panel has a <Menu> but Type Modeless — the
		// substring "panel" in its id must not promote it to a panel.
		expect(labels.has("app.ty-plus.dev.dialog-background-panel")).toBe(false);
	});

	it("excludes Panel-type blocks with an empty menu", () => {
		const xml = `<Extension Id="app.ty-plus.dev.panel9"><DispatchInfo><UI><Type>Panel</Type><Menu>   </Menu></UI></DispatchInfo></Extension>`;
		expect(parsePanelMenuLabels(xml).size).toBe(0);
	});
});

const ref = (over: Partial<SurfaceRef>): SurfaceRef => ({
	extensionId: "app.ty-plus.dev.panel1",
	port: 9100,
	surfaceId: "panel-1",
	kind: "panel",
	...over,
});

describe("panelPredicate", () => {
	it("uses the manifest panel set when labels are known", () => {
		const isPanel = panelPredicate(parsePanelMenuLabels(MANIFEST));
		expect(isPanel(ref({}))).toBe(true);
		expect(
			isPanel(
				ref({
					extensionId: "app.ty-plus.dev.panel5",
					surfaceId: "panel-5",
				}),
			),
		).toBe(false); // not in this manifest sample
		expect(
			isPanel(
				ref({
					extensionId: "app.ty-plus.dev.dialog-background-panel",
					surfaceId: "dialog-background-panel",
					kind: "panel", // .debug substring misclassification
				}),
			),
		).toBe(false);
	});

	it("falls back to kind minus .dialog ids when the manifest is unreadable", () => {
		const isPanel = panelPredicate(new Map());
		expect(isPanel(ref({}))).toBe(true);
		expect(
			isPanel(
				ref({
					extensionId: "app.ty-plus.dev.dialog-background-panel",
					surfaceId: "dialog-background-panel",
					kind: "panel",
				}),
			),
		).toBe(false);
		expect(
			isPanel(
				ref({
					extensionId: "app.ty-plus.dev.dialog-settings",
					surfaceId: "dialog-settings",
					kind: "dialog",
				}),
			),
		).toBe(false);
	});
});
