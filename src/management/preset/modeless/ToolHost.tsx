import { DialogBody } from "@ty-plus/ui";
import { type JSX, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	createCepSurfaceTransport,
	installSurfaceClosingAnnounce,
	readCepOpenParams,
	scheduleSurfaceReadyAnnounces,
} from "@/management/ae/cep/transport";
import { Shell } from "@/management/dialog";
import { readPhysicalExtensionId } from "@/management/dialog/modeless/surface-id";
import { DialogRoot } from "@/management/dialog/Root";
import {
	AuthoringField,
	AuthoringGrid,
} from "@/management/preset/authoring-layout";
import { isPresetToolDialogSurfaceId } from "@/management/preset/registry";
import {
	primePresetToolHandoffPayloadCache,
	tryConsumePresetToolHandoff,
} from "@/management/preset/requests/toolHandoffFile";
import { PRESET_TOOL_OPEN_BUS_CHANNEL } from "@/management/preset/requests/toolOpenChannel";
import type { SurfaceMessageEnvelope } from "@/management/workspace/surface/contract";
import { css } from "@/styled-system/css";

const BOOT_SURFACE_ID = "dialog-preset-tool-boot" as const;

const shellContentClass = css({
	display: "flex",
	minHeight: "0",
	flex: "1",
	flexDirection: "column",
	backgroundColor: "surface.dialog",
});

const errorTextClass = css({
	margin: "0",
	fontSize: "shell-text-sm",
	color: "red.400",
});

const bootColumnClass = css({
	display: "flex",
	width: "full",
	minWidth: "0",
	flexDirection: "column",
	gap: "shell",
});

const preparingRowClass = css({
	display: "flex",
	width: "full",
	minWidth: "0",
	alignItems: "center",
	gap: "3",
	borderRadius: "shell-sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.panel",
	paddingInline: "3",
	paddingBlock: "2",
	fontSize: "shell-text-sm",
	color: "text.muted",
});

const preparingLabelClass = css({
	flexShrink: "0",
});

const progressTrackClass = css({
	position: "relative",
	height: "1",
	minWidth: "0",
	flex: "1",
	overflow: "hidden",
	borderRadius: "full",
	backgroundColor: "surface.widget",
});

const progressBarClass = css({
	position: "absolute",
	top: "0",
	bottom: "0",
	left: "0",
	width: "1/3",
	borderRadius: "full",
	backgroundColor: "text.accent",
	opacity: 0.35,
	animation: "pulse",
});

const placeholderFieldClass = css({
	display: "flex",
	width: "full",
	minWidth: "0",
	flexDirection: "column",
	gap: "1",
});

const placeholderFieldTightClass = css({
	display: "flex",
	width: "full",
	minWidth: "0",
	flexDirection: "column",
	gap: "2",
});

function parsePresetToolSurfaceId(payload: unknown): string | null {
	if (!payload || typeof payload !== "object") {
		return null;
	}
	const raw = (payload as { presetToolSurfaceId?: unknown })
		.presetToolSurfaceId;
	if (typeof raw !== "string") {
		return null;
	}
	const trimmed = raw.trim();
	if (!trimmed || !isPresetToolDialogSurfaceId(trimmed)) {
		return null;
	}
	return trimmed;
}

function tryReadSurfaceFromCepArgs(win: Window): string | null {
	const args = readCepOpenParams<Record<string, unknown>>(win);
	if (!args) {
		return null;
	}
	const sid = parsePresetToolSurfaceId(args);
	if (sid) {
		// Issue #926: args-delivered opens (incl. keep-alive reopens via the
		// surfaceOpen override) never consume the handoff file, so prime the
		// payload cache from the same params to keep it this open's payload.
		primePresetToolHandoffPayloadCache(args);
	}
	return sid;
}

function BootBody({ bootError }: { bootError: string | null }): JSX.Element {
	const { t } = useTranslation("presets");
	if (bootError) {
		return <p className={errorTextClass}>{bootError}</p>;
	}
	return (
		<div className={bootColumnClass}>
			<div className={preparingRowClass}>
				<span className={preparingLabelClass}>
					{t("presetTool.boot.preparing")}
				</span>
				<div aria-hidden className={progressTrackClass}>
					<span className={progressBarClass} />
				</div>
			</div>
			<AuthoringGrid>
				<AuthoringField span={3}>
					<div className={placeholderFieldClass}>
						<span
							className={css({
								height: "3",
								width: "20",
								borderRadius: "shell-sm",
								backgroundColor: "surface.widget",
								animation: "pulse",
							})}
						/>
						<span
							className={css({
								display: "block",
								height: "9",
								width: "full",
								borderRadius: "shell-sm",
								backgroundColor: "surface.widget",
								animation: "pulse",
							})}
						/>
					</div>
				</AuthoringField>
				<AuthoringField span={3}>
					<div className={placeholderFieldClass}>
						<span
							className={css({
								height: "3",
								width: "14",
								borderRadius: "shell-sm",
								backgroundColor: "surface.widget",
								animation: "pulse",
							})}
						/>
						<span
							className={css({
								display: "block",
								height: "9",
								width: "full",
								borderRadius: "shell-sm",
								backgroundColor: "surface.widget",
								animation: "pulse",
							})}
						/>
					</div>
				</AuthoringField>
				<AuthoringField span={6}>
					<div className={placeholderFieldClass}>
						<span
							className={css({
								height: "3",
								width: "24",
								borderRadius: "shell-sm",
								backgroundColor: "surface.widget",
								animation: "pulse",
							})}
						/>
						<span
							className={css({
								display: "block",
								height: "9",
								width: "full",
								borderRadius: "shell-sm",
								backgroundColor: "surface.widget",
								animation: "pulse",
							})}
						/>
					</div>
				</AuthoringField>
				<AuthoringField span={3}>
					<div className={placeholderFieldTightClass}>
						<span
							className={css({
								height: "3",
								width: "16",
								borderRadius: "shell-sm",
								backgroundColor: "surface.widget",
								animation: "pulse",
							})}
						/>
						<span
							className={css({
								display: "block",
								height: "32",
								width: "full",
								borderRadius: "shell-sm",
								backgroundColor: "surface.widget",
								animation: "pulse",
							})}
						/>
					</div>
				</AuthoringField>
				<AuthoringField span={3}>
					<div className={placeholderFieldTightClass}>
						<span
							className={css({
								height: "3",
								width: "20",
								borderRadius: "shell-sm",
								backgroundColor: "surface.widget",
								animation: "pulse",
							})}
						/>
						<span
							className={css({
								display: "block",
								height: "32",
								width: "full",
								borderRadius: "shell-sm",
								backgroundColor: "surface.widget",
								animation: "pulse",
							})}
						/>
					</div>
				</AuthoringField>
			</AuthoringGrid>
		</div>
	);
}

/**
 * Modeless host for the CEP preset-add pool. `getArguments` is often
 * empty, and in AE the APPLICATION `dispatchEvent` may not reach a
 * modeless surface, so the handoff file under userData
 * (`writePresetToolHandoff`) is the primary path.
 */
export function ToolHost({
	surfaceIdRef: externalSurfaceIdRef,
}: {
	/**
	 * Issue #920: keep-alive pool surfaces share this ref with their host
	 * so `parked`/`closing` lifecycle announces can name the resolved
	 * preset-tool surface id instead of the boot placeholder.
	 */
	surfaceIdRef?: { current: string | null };
} = {}): JSX.Element {
	const { t } = useTranslation("presets");
	const [surfaceId, setSurfaceId] = useState<string | null>(null);
	const [bootError, setBootError] = useState<string | null>(null);
	const latestBusHintRef = useRef<SurfaceMessageEnvelope | null>(null);
	const handoffBusyRef = useRef(false);
	const innerSurfaceIdRef = useRef<string | null>(null);
	const surfaceIdRef = externalSurfaceIdRef ?? innerSurfaceIdRef;

	// Issue #904: pool surfaces announce teardown so openers defer the next
	// requestOpenExtension for this pool slot until host teardown settles.
	// CEP drops dispatches during boot/unload, so the helper announces on
	// beforeunload and via a window.close wrapper while the surface lives.
	useEffect(() => {
		return installSurfaceClosingAnnounce(window, () => ({
			extensionId: readPhysicalExtensionId(),
			surfaceId: surfaceIdRef.current ?? BOOT_SURFACE_ID,
		}));
	}, [surfaceIdRef]);

	useEffect(() => {
		let cancelled = false;
		let timerId: number | null = null;
		const resolvedRef = { current: false };
		// Issue #961: on a keep-alive reopen the shared surfaceIdRef still
		// holds the PREVIOUS tool's id, which means getArguments() and the
		// open-params override are definitionally stale (they only refresh
		// at process boot / last consumed open). Resolving from them can
		// mount the wrong preset tool — e.g. a layer-comp open landing on a
		// surface parked from an animation-preset dialog. Reopens must
		// resolve from this open's handoff file / bus hint instead.
		const isReopen =
			surfaceIdRef.current !== null && surfaceIdRef.current !== undefined;

		const apply = (sid: string): void => {
			if (cancelled || resolvedRef.current) {
				return;
			}
			resolvedRef.current = true;
			if (timerId !== null && timerId !== undefined) {
				window.clearTimeout(timerId);
				timerId = null;
			}
			surfaceIdRef.current = sid;
			setSurfaceId(sid);
			// Issue #893: pool surfaces have no fixed surfaceId at boot, so the
			// ready announcement fires here once the handoff resolves one.
			scheduleSurfaceReadyAnnounces(window, {
				extensionId: readPhysicalExtensionId(),
				surfaceId: sid,
			});
		};

		const drainBusHint = (): void => {
			if (cancelled || resolvedRef.current) {
				return;
			}
			const myExt = readPhysicalExtensionId().trim();
			const hint = latestBusHintRef.current;
			if (!myExt || !hint) {
				return;
			}
			const target =
				typeof hint.targetSurfaceId === "string"
					? hint.targetSurfaceId.trim()
					: "";
			if (target && target !== myExt) {
				return;
			}
			const sid = parsePresetToolSurfaceId(hint.payload);
			if (!sid) {
				return;
			}
			latestBusHintRef.current = null;
			if (
				hint.payload &&
				typeof hint.payload === "object" &&
				!Array.isArray(hint.payload)
			) {
				primePresetToolHandoffPayloadCache(
					hint.payload as Record<string, unknown>,
				);
			}
			apply(sid);
		};

		const tryHandoffFile = (): void => {
			if (cancelled || resolvedRef.current || handoffBusyRef.current) {
				return;
			}
			const myExt = readPhysicalExtensionId().trim();
			if (!myExt) {
				return;
			}
			handoffBusyRef.current = true;
			void tryConsumePresetToolHandoff(window, myExt).then((sid) => {
				handoffBusyRef.current = false;
				if (cancelled || resolvedRef.current || !sid) {
					return;
				}
				apply(sid);
			});
		};

		const tick = (): void => {
			if (cancelled || resolvedRef.current) {
				return;
			}
			if (!isReopen) {
				const fromArgs = tryReadSurfaceFromCepArgs(window);
				if (fromArgs) {
					apply(fromArgs);
					return;
				}
			}
			drainBusHint();
			tryHandoffFile();
		};

		const fromArgsImmediate = isReopen
			? null
			: tryReadSurfaceFromCepArgs(window);
		if (fromArgsImmediate) {
			apply(fromArgsImmediate);
			return () => {
				cancelled = true;
			};
		}

		const transport = createCepSurfaceTransport(window);
		const onMessage = (msg: SurfaceMessageEnvelope): void => {
			if (cancelled || resolvedRef.current) {
				return;
			}
			if (
				msg.channel !== PRESET_TOOL_OPEN_BUS_CHANNEL ||
				msg.kind !== "publish"
			) {
				return;
			}
			const myExt = readPhysicalExtensionId().trim();
			const target =
				typeof msg.targetSurfaceId === "string"
					? msg.targetSurfaceId.trim()
					: "";
			if (target && !myExt) {
				latestBusHintRef.current = msg;
				return;
			}
			if (target && myExt && target !== myExt) {
				return;
			}
			const sid = parsePresetToolSurfaceId(msg.payload);
			if (sid) {
				if (
					msg.payload &&
					typeof msg.payload === "object" &&
					!Array.isArray(msg.payload)
				) {
					primePresetToolHandoffPayloadCache(
						msg.payload as Record<string, unknown>,
					);
				}
				apply(sid);
			}
		};
		const unsubBus = transport.subscribe(onMessage);

		const onWake = (): void => {
			tick();
		};
		window.addEventListener("focus", onWake);
		document.addEventListener("visibilitychange", onWake);

		// The bus hint and getArguments() paths resolve instantly; the file
		// handoff poll is only a fallback, so it backs off instead of running
		// at a fixed 32ms for the whole boot window (issue #897). Fast phase
		// covers the first ~2s, mid phase brings the total fast window to
		// ~19s (same as the old 600-tick window), then a 1s slow poll stays
		// alive: a re-open can only focus this surface, so a late handoff
		// would otherwise never be consumed and the slot stays dead.
		const fastTicks = 62;
		const midTicks = 68;
		const slowTickMs = 1000;
		const errorTick = fastTicks + midTicks;
		let ticks = 0;
		let bootErrorShown = false;
		const schedule = (): void => {
			if (cancelled || resolvedRef.current) {
				return;
			}
			const delay =
				ticks < fastTicks ? 32 : ticks < errorTick ? 250 : slowTickMs;
			timerId = window.setTimeout(() => {
				timerId = null;
				if (cancelled || resolvedRef.current) {
					return;
				}
				ticks += 1;
				if (ticks === errorTick && !bootErrorShown) {
					bootErrorShown = true;
					setBootError(t("presetTool.boot.handoffError"));
				}
				tick();
				schedule();
			}, delay);
		};
		schedule();

		tick();

		return () => {
			cancelled = true;
			unsubBus();
			window.removeEventListener("focus", onWake);
			document.removeEventListener("visibilitychange", onWake);
			if (timerId !== null && timerId !== undefined) {
				window.clearTimeout(timerId);
			}
		};
	}, [t, surfaceIdRef]);

	if (surfaceId) {
		return <DialogRoot surfaceId={surfaceId} />;
	}

	return (
		<Shell
			title={t("presetTool.boot.title")}
			surfaceId={BOOT_SURFACE_ID}
			contentClassName={shellContentClass}
		>
			<DialogBody>
				<BootBody bootError={bootError} />
			</DialogBody>
		</Shell>
	);
}
