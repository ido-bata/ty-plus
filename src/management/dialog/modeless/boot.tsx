import { useEffect, useReducer } from "react";
import { createRoot } from "react-dom/client";

import { PanelRoot } from "@/management/ae/cep/entry/PanelRoot";
import { detectCepHostCode } from "@/management/ae/cep/runtime";
import {
	installSurfaceClosingAnnounce,
	scheduleSurfaceReadyAnnounces,
} from "@/management/ae/cep/transport";
import {
	enableCepBroadcast,
	enableInterceptor,
	flushOnAEPanelClose,
	initializeLogRetention,
} from "@/management/debug/console/middleware/interceptor";
import { buildDebugConsoleContextMenu } from "@/management/debug/console/ui/context-menu";
import {
	getCurrentFilterLevel,
	getCurrentMessageCount,
	setLastCtxMessageId,
} from "@/management/debug/console/ui/ctx-state";
import { DebugDialogRoot } from "@/management/debug/console/ui/overlays/dialog-root";
import { installGlobalErrorReporting } from "@/management/debug/globalErrorReporter";
import { createLogger } from "@/management/debug/logger";
import { ModelessKeepAliveHost } from "@/management/dialog/modeless/KeepAliveHost";
import { isKeepAliveModelessExtensionId } from "@/management/dialog/modeless/keep-alive";
import { ModelessDialogRoot } from "@/management/dialog/modeless/Root";
import {
	readPhysicalExtensionId,
	resolveDialogSurfaceIdForBoot,
} from "@/management/dialog/modeless/surface-id";
import {
	installCepJsonContextMenuRewrite,
	registerCepJsonContextMenuSurface,
} from "@/management/dialog/popup/context-menu";
import { applyCepModelessShellLayoutGuards } from "@/management/dialog/routing/layout";
import { initializeI18n } from "@/management/i18n";
import { NotificationContainer } from "@/management/online/notification/Container";
import { ErrorBoundary } from "@/management/panel/boundaries/ErrorBoundary";
import {
	bootstrapCepShellThemeHydration,
	installCepShellStyleRecoveryOnResize,
} from "@/management/panel/inject-styles";
import {
	isDegradedGatewayBootResult,
	labelOfGatewayBootFailureReason,
	tryBuildCloudGateway,
} from "@/management/panel/startup/cloudGatewayBoot";
import { ToolHost } from "@/management/preset/modeless/ToolHost";
import { isPresetAddPoolExtensionId } from "@/management/preset/requests/addDialogPool";
import { resolveOpenerWorkspacePanelId } from "@/management/workspace/surface/openerPanelId";

const modelessLog = createLogger("modeless");

// Diagnostics for #935/#892: last completed boot stage, readable via
// CDP on a wedged surface (`window.__tyPlusBootStage`).
const markBootStage = (stage: string): void => {
	(window as Window & { __tyPlusBootStage?: string }).__tyPlusBootStage = stage;
};

// Diagnostics for #935/#892: capture React root error callbacks and the
// first commit so a wedge stage is identifiable from CDP
// (`__tyPlusBootStage` / `__tyPlusRootError`).
const captureRootError =
	(kind: string) =>
	(error: unknown): void => {
		const w = window as Window & { __tyPlusRootError?: string };
		markBootStage(`root-${kind}`);
		w.__tyPlusRootError =
			error instanceof Error
				? `${kind}: ${error.name}: ${error.message} @ ${(error.stack ?? "").split("\n").slice(1, 4).join(" | ").slice(0, 400)}`
				: `${kind}: ${String(error)}`;
	};

const MODELLESS_ROOT_OPTIONS = {
	onCaughtError: captureRootError("caught"),
	onRecoverableError: captureRootError("recoverable"),
	onUncaughtError: captureRootError("uncaught"),
} as const;

const BootCommitProbe = (): null => {
	useEffect(() => {
		markBootStage("react-committed");
	}, []);
	return null;
};

/**
 * Issue #710: `DebugDialogRoot` reads `i18n.t` directly during render, so it
 * does not react to i18n init finishing after the first paint. Re-render once
 * the shared init promise settles; a rejected init keeps the previous
 * empty-label behaviour.
 */
function DebugConsoleI18nGate({
	i18nReady,
	surfaceId,
}: {
	i18nReady: Promise<unknown>;
	surfaceId: string;
}) {
	const [, bump] = useReducer((count: number) => count + 1, 0);
	useEffect(() => {
		let live = true;
		void i18nReady.then(
			() => {
				if (live) {
					bump();
				}
			},
			() => {},
		);
		return () => {
			live = false;
		};
	}, [i18nReady]);
	return <DebugDialogRoot surfaceId={surfaceId} />;
}

/** CEP Modeless HTML entry (`modeless/index.html` → `entry/dialog.tsx` shim). */
export async function bootTyPlusModelessDialog(): Promise<void> {
	markBootStage("entry");
	bootstrapCepShellThemeHydration(window);
	installCepShellStyleRecoveryOnResize(window);
	enableInterceptor();
	enableCepBroadcast(window);
	// Issue #140: route uncaught errors / rejections into the debug log bus.
	installGlobalErrorReporting(window, "modeless");
	// Issue #79: wire `panel_before_close` / `panel_destroyed` on the modeless
	// (debug-console) surface so the in-memory log buffer is flushed and the
	// session marker is written before AE destroys the panel.
	flushOnAEPanelClose(window);

	applyCepModelessShellLayoutGuards(window);

	const mount = document.getElementById("app");
	if (!mount) {
		throw new Error("Missing #app mount point"); // i18n-exempt: internal diagnostic — not rendered as UI copy
	}

	const isCep =
		typeof (window as unknown as { __adobe_cep__?: unknown }).__adobe_cep__ !==
			"undefined" ||
		typeof (window as unknown as { CSInterface?: unknown }).CSInterface !==
			"undefined";

	const hostCode = detectCepHostCode();
	const extensionId = readPhysicalExtensionId();
	const isPresetToolPool = isPresetAddPoolExtensionId(extensionId);
	// Issue #71: boot-stage markers. "Uncaught [object Event]" reports on
	// dialog-settings gave no indication of how far boot progressed; these
	// debug entries bracket the async gaps so the debug console shows the
	// last completed stage.
	modelessLog.debug("[modeless] boot: resolving dialog surface id", {
		action: "boot:surface-id",
	});
	markBootStage("pre-surface-id");
	const surfaceId = isPresetToolPool
		? ""
		: await resolveDialogSurfaceIdForBoot();
	markBootStage("surface-id-resolved");
	modelessLog.debug("[modeless] boot: dialog surface id resolved", {
		action: "boot:surface-id",
		context: { surfaceId, isPresetToolPool },
	});

	// Issue #904: announce teardown so openers defer the next
	// requestOpenExtension until the host finishes destroying this surface's
	// browser process (libcef respawn race, ae-a8n#483 family). Pool surfaces
	// announce from ToolHost once their concrete surfaceId resolves.
	// CEP drops dispatches during boot/unload, so the helper announces on
	// beforeunload and via a window.close wrapper while the surface lives.
	if (!isPresetToolPool) {
		installSurfaceClosingAnnounce(window, () => ({ extensionId, surfaceId }));
	}

	// Issue #710: start i18n init concurrently for every surface. The
	// debug-console path renders before this resolves so it can surface boot
	// failures, but Panel reads `i18n.t` non-reactively — the gate below
	// re-renders once init settles so labels populate.
	const i18nInit = initializeI18n(window);
	i18nInit.catch((error) => {
		modelessLog.warn("[modeless] boot: i18n init failed", {
			context: { error: String(error) },
		});
	});

	if (surfaceId === "debug-console") {
		void initializeLogRetention(window).catch((error) => {
			modelessLog.warn("[debug-console] log retention unavailable", {
				context: { error: String(error) },
			});
		});
		const debugMenuPayload = buildDebugConsoleContextMenu({
			filterLevel: getCurrentFilterLevel(),
			autoScroll: true,
			messageCount: getCurrentMessageCount(),
		});
		installCepJsonContextMenuRewrite(window, surfaceId, debugMenuPayload);
		registerCepJsonContextMenuSurface(surfaceId, {
			buildPayload: (event: MouseEvent) => {
				const el = event.target instanceof Element ? event.target : null;
				const row = el?.closest("[data-debug-msg-id]");
				const msgId = row?.getAttribute("data-debug-msg-id") ?? null;
				setLastCtxMessageId(msgId);
				return buildDebugConsoleContextMenu({
					filterLevel: getCurrentFilterLevel(),
					autoScroll: true,
					messageCount: getCurrentMessageCount(),
				});
			},
			onMenuSelect: (menuId) => {
				const win = window as Window & {
					__tyPlusDebugCtxHandler?: (id: string) => void;
				};
				win.__tyPlusDebugCtxHandler?.(menuId);
			},
		});
		createRoot(mount, MODELLESS_ROOT_OPTIONS).render(
			<ErrorBoundary name={surfaceId || "debug-console"}>
				<DebugConsoleI18nGate i18nReady={i18nInit} surfaceId={surfaceId} />
				<BootCommitProbe />
			</ErrorBoundary>,
		);
		scheduleSurfaceReadyAnnounces(window, { extensionId, surfaceId });
		return;
	}

	markBootStage("pre-i18n");
	await i18nInit;
	markBootStage("i18n-resolved");

	const contextMenuSurfaceKey =
		isPresetToolPool && extensionId.trim().length > 0 ? extensionId : surfaceId;
	installCepJsonContextMenuRewrite(window, contextMenuSurfaceKey);

	const panelSurfaceId =
		isPresetToolPool && extensionId.trim().length > 0 ? extensionId : surfaceId;
	const openerWorkspacePanelId = resolveOpenerWorkspacePanelId(window);

	// Online surfaces (preset library, notification center, package
	// install) resolve data services from the per-realm cloud gateway
	// singleton populated by `tryBuildCloudGateway`. Without this boot
	// every `getDataServices()` call in a modeless realm throws
	// `GatewayBootRequiredError`, so the catalog rendered its degraded
	// empty state permanently. Composition construction is local-only;
	// the worker child still spawns lazily on the first online op.
	// Preset-tool pool slots stay excluded: they only author local
	// presets and would each pay a composition build for nothing.
	if (!isPresetToolPool) {
		const cloudGatewayBootResult = tryBuildCloudGateway(window, {
			// Modeless surfaces have no `__TY_PLUS_PANEL_SURFACE_ID__`; an
			// update-bus responder here would resolve to `panel-1` and
			// double-execute installs targeted at the real panel.
			installUpdateResponder: false,
			// `$.global.tyPlusOnlineState` is shared session-wide
			// (last-writer-wins); only panels own the host-visible state.
			publishHostOnlineState: false,
			// Boot probes are panel-boot diagnostics; N modeless surfaces
			// would each pay two worker round-trips for no added signal.
			probesEnabled: false,
		});
		if (isDegradedGatewayBootResult(cloudGatewayBootResult)) {
			modelessLog.warn("[modeless] cloud gateway boot degraded", {
				context: {
					surfaceId,
					reason: cloudGatewayBootResult.failure.reason,
					label: labelOfGatewayBootFailureReason(
						cloudGatewayBootResult.failure.reason,
					),
				},
			});
		}
	}

	modelessLog.debug("[modeless] boot: i18n initialized", {
		action: "boot:i18n",
	});

	// Issue #918/#920: high-churn dialogs keep their surface alive — close
	// parks (hides) instead of tearing down the CEP browser process, and the
	// next open refocuses the same surface with fresh params via the
	// surfaceOpen bus. Preset-add pool slots (#920) get the same treatment:
	// their opener prefers claiming a parked slot, and ToolHost re-resolves
	// the concrete preset-tool surfaceId from the delivered params on
	// remount. Other surfaces keep the spawn-per-open lifecycle.
	if (isPresetToolPool) {
		// Shared box: ToolHost writes the resolved preset-tool surfaceId here
		// so keep-alive lifecycle announces can name it.
		const poolSurfaceIdBox: { current: string | null } = { current: null };
		createRoot(mount, MODELLESS_ROOT_OPTIONS).render(
			<>
				<ModelessKeepAliveHost
					win={window}
					extensionId={extensionId}
					surfaceId=""
					resolveSurfaceId={() => poolSurfaceIdBox.current ?? extensionId}
					context={{
						isCep,
						hostCode,
						panelSurfaceId,
						extensionId,
					}}
					renderDialog={() => <ToolHost surfaceIdRef={poolSurfaceIdBox} />}
				/>
				<BootCommitProbe />
			</>,
		);
	} else if (isKeepAliveModelessExtensionId(extensionId)) {
		createRoot(mount, MODELLESS_ROOT_OPTIONS).render(
			<>
				<ModelessKeepAliveHost
					win={window}
					extensionId={extensionId}
					surfaceId={surfaceId}
					context={{
						isCep,
						hostCode,
						panelSurfaceId,
						extensionId,
					}}
					renderDialog={() => <ModelessDialogRoot surfaceId={surfaceId} />}
				/>
				<BootCommitProbe />
			</>,
		);
	} else {
		createRoot(mount, MODELLESS_ROOT_OPTIONS).render(
			<PanelRoot
				value={{
					isCep,
					hostCode,
					panelSurfaceId,
					extensionId,
					openerWorkspacePanelId,
				}}
			>
				{/* Issue #140: keep a render failure inside this dialog surface
				    instead of blanking the whole modeless window. */}
				<ErrorBoundary name={surfaceId || "modeless"}>
					{isPresetToolPool ? (
						<ToolHost />
					) : (
						<ModelessDialogRoot surfaceId={surfaceId} />
					)}
					<NotificationContainer />
					<BootCommitProbe />
				</ErrorBoundary>
			</PanelRoot>,
		);
	}
	if (!isPresetToolPool) {
		// SCN-HOST-01 log oracle: panel-originated workspace-shell dialog
		// opens must leave a modeless-scope boot marker. This line used to
		// come from the removed `entry/dialog-bootstrap.tsx` path (#609).
		modelessLog.info("[ty-plus] workspace shell dialog boot started", {
			action: "boot:workspace-shell-dialog",
			context: { surfaceId },
		});
	}
	markBootStage("render-scheduled");
	modelessLog.debug("[modeless] boot: initial render scheduled", {
		action: "boot:render",
		context: { surfaceId },
	});
	// Issue #893: preset-tool pool surfaces announce from ToolHost once the
	// handoff resolves a concrete surfaceId — `surfaceId` is empty here.
	if (!isPresetToolPool) {
		scheduleSurfaceReadyAnnounces(window, { extensionId, surfaceId });
	}
}
