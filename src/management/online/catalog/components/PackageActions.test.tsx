// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/management/i18n/index";
import type { PresetSearchItem } from "@/management/online/contract";
import type {
	CatalogPackageController,
	CatalogPackageStatus,
} from "../usePackages";
import {
	PackageActions,
	PackageStateBadge,
	PackageStatusNote,
} from "./PackageActions";

afterEach(cleanup);

const pluginItem: PresetSearchItem = {
	presetId: "lower-third-pack",
	revision: 1,
	name: "Lower Third Pack",
	type: "plugin",
	platforms: ["after-effects"],
	author: { name: "ty-plus" },
	license: { id: "MIT" },
	publishedAt: "2026-12-01T00:00:00Z",
	creatorId: "creator-42",
};

const presetItem: PresetSearchItem = {
	...pluginItem,
	type: "preset",
	creatorId: undefined,
};

const controllerWith = (
	state:
		| "not-installed"
		| "installed"
		| "update-available"
		| "incompatible"
		| "revoked"
		| "offline",
	overrides: Partial<CatalogPackageController> = {},
): CatalogPackageController => ({
	statusFor: (): CatalogPackageStatus => ({ state, busy: false }),
	install: vi.fn().mockResolvedValue(undefined),
	uninstall: vi.fn().mockResolvedValue(undefined),
	refresh: vi.fn().mockResolvedValue(undefined),
	...overrides,
});

describe("PackageStateBadge", () => {
	it("renders nothing for not-installed rows", () => {
		const { container } = render(<PackageStateBadge state="not-installed" />);
		expect(container.firstChild).toBeNull();
	});

	it("renders the localized state label and data attribute", () => {
		const { container } = render(
			<PackageStateBadge state="update-available" />,
		);
		const badge = container.querySelector("[data-package-state]");
		expect(badge?.getAttribute("data-package-state")).toBe("update-available");
		expect(badge?.textContent).toBe(
			i18n.t("online:catalog.package.stateUpdateAvailable"),
		);
	});
});

describe("PackageActions", () => {
	it("returns null for preset rows so callers keep the legacy button", () => {
		const { container } = render(
			<PackageActions
				item={presetItem}
				controller={controllerWith("not-installed")}
				iconSize={10}
			/>,
		);
		expect(container.firstChild).toBeNull();
	});

	it("shows an install action for a compatible not-installed package", () => {
		const controller = controllerWith("not-installed");
		const { getByTitle } = render(
			<PackageActions
				item={pluginItem}
				controller={controller}
				iconSize={10}
			/>,
		);
		const button = getByTitle(i18n.t("online:catalog.package.actionInstall"));
		fireEvent.click(button);
		expect(controller.install).toHaveBeenCalledWith(pluginItem);
	});

	it("shows update + uninstall for update-available packages", () => {
		const controller = controllerWith("update-available");
		const { getByTitle } = render(
			<PackageActions
				item={pluginItem}
				controller={controller}
				iconSize={10}
			/>,
		);
		fireEvent.click(getByTitle(i18n.t("online:catalog.package.actionUpdate")));
		expect(controller.install).toHaveBeenCalledWith(pluginItem);
		fireEvent.click(
			getByTitle(i18n.t("online:catalog.package.actionUninstall")),
		);
		expect(controller.uninstall).toHaveBeenCalledWith(pluginItem);
	});

	it("shows only uninstall for up-to-date installed packages", () => {
		const controller = controllerWith("installed");
		const { getByTitle, queryByTitle } = render(
			<PackageActions
				item={pluginItem}
				controller={controller}
				iconSize={10}
			/>,
		);
		expect(
			queryByTitle(i18n.t("online:catalog.package.actionInstall")),
		).toBeNull();
		fireEvent.click(
			getByTitle(i18n.t("online:catalog.package.actionUninstall")),
		);
		expect(controller.uninstall).toHaveBeenCalledWith(pluginItem);
	});

	it("disables actions while busy", () => {
		const controller = controllerWith("not-installed", {
			statusFor: () => ({ state: "not-installed", busy: true }),
		});
		const { getByTitle } = render(
			<PackageActions
				item={pluginItem}
				controller={controller}
				iconSize={10}
			/>,
		);
		expect(
			getByTitle(i18n.t("online:catalog.package.actionWorking")),
		).toBeDisabled();
	});

	it("renders a disabled incompatible affordance", () => {
		const controller = controllerWith("incompatible");
		const { getByTitle, queryByTitle } = render(
			<PackageActions
				item={pluginItem}
				controller={controller}
				iconSize={10}
			/>,
		);
		expect(
			getByTitle(i18n.t("online:catalog.package.stateIncompatible")),
		).toBeDisabled();
		expect(
			queryByTitle(i18n.t("online:catalog.package.actionInstall")),
		).toBeNull();
	});
});

describe("PackageStatusNote", () => {
	it("renders the fail-soft message for package rows", () => {
		const controller = controllerWith("not-installed", {
			statusFor: () => ({
				state: "not-installed",
				busy: false,
				message: { text: "Offline — try again.", tone: "error" },
			}),
		});
		const { container } = render(
			<PackageStatusNote item={pluginItem} controller={controller} />,
		);
		const note = container.querySelector("[data-package-message]");
		expect(note?.textContent).toBe("Offline — try again.");
	});

	it("renders nothing without a message or for preset rows", () => {
		const controller = controllerWith("installed");
		const { container } = render(
			<PackageStatusNote item={pluginItem} controller={controller} />,
		);
		expect(container.firstChild).toBeNull();
		const { container: presetContainer } = render(
			<PackageStatusNote item={presetItem} controller={controller} />,
		);
		expect(presetContainer.firstChild).toBeNull();
	});
});
