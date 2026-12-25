/**
 * Surface discovery for ty-plus E2E runs (Issue #108).
 *
 * The installed bundle's `.debug` file maps every extension id to its CEP
 * debug port. This module parses it (dev flavor ports start at 9170,
 * release at 8970) and resolves live CDP targets per port.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import { type Cdp, type CdpTarget, connect, listTargets } from "../cdp";

type SurfaceKind = "panel" | "dialog" | "debug-console" | "unknown";

export type SurfaceRef = {
	extensionId: string;
	port: number;
	surfaceId: string;
	kind: SurfaceKind;
};

export type LiveSurface = SurfaceRef & {
	target: CdpTarget;
};

const EXTENSION_ID = /<Extension\s+Id="([^"]+)"/g;
const PORT = /<Host\s+Name="[^"]+"\s+Port="(\d+)"/;

export const parseDebugFile = async (
	debugPath: string,
): Promise<SurfaceRef[]> => {
	const xml = await readFile(debugPath, "utf8");
	const surfaces: SurfaceRef[] = [];
	for (const match of xml.matchAll(EXTENSION_ID)) {
		const extensionId = match[1];
		if (!extensionId) continue;
		const rest = xml.slice(match.index ?? 0);
		const portMatch = rest.match(PORT);
		if (!portMatch?.[1]) continue;
		const port = Number(portMatch[1]);
		const kind: SurfaceKind = extensionId.includes("panel")
			? "panel"
			: extensionId.includes("debug-console")
				? "debug-console"
				: extensionId.includes("dialog") || extensionId.endsWith(".dialog")
					? "dialog"
					: "unknown";
		const surfaceId = extensionId
			.replace(/^app\.ty-plus(\.dev)?\./, "")
			.replace(/^panel(\d+)$/, "panel-$1");
		surfaces.push({ extensionId, port, surfaceId, kind });
	}
	return surfaces;
};

/**
 * Returns the `.debug` file for an installed bundle directory. Dev bundles
 * ship `dist/<flavor>/.debug`; the CEP install dir may be a symlink to it.
 */
export const findDebugFile = async (extensionDir: string): Promise<string> => {
	for (const candidate of [".debug", ".debugPanel"]) {
		const p = path.join(extensionDir, candidate);
		try {
			await readFile(p, "utf8");
			return p;
		} catch {
			// try next
		}
	}
	throw new Error(`no .debug file under ${extensionDir}`);
};

/**
 * Whether a CEP surface's CDP debug endpoint is still answering HTTP on
 * `port`. A live page target is NOT required: a closed-but-lingering
 * CEPHtmlEngine keeps its devtools server up (and keeps the fixed `.debug`
 * port bound) long after the window is gone, which is exactly what makes a
 * fast close → reopen fail `bind()` with WSAEADDRINUSE on Windows.
 */
export const isDebugPortBound = async (port: number): Promise<boolean> => {
	try {
		// Any HTTP response — even an error status — proves something still
		// listens on the port. Only a connection failure means it is free.
		await fetch(`http://localhost:${port}/json/list`, {
			signal: AbortSignal.timeout(2_000),
		});
		return true;
	} catch {
		return false;
	}
};

/**
 * Wait until `port` stops serving CDP (previous engine exited) or throw a
 * diagnostic naming the port. Used before re-opening a surface whose port a
 * lingering CEPHtmlEngine may still hold.
 */
export const waitForDebugPortFree = async (
	port: number,
	timeoutMs = 20_000,
	intervalMs = 500,
	isBound: (port: number) => Promise<boolean> = isDebugPortBound,
): Promise<void> => {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (!(await isBound(port))) return;
		await new Promise((r) => setTimeout(r, intervalMs));
	}
	if (await isBound(port)) {
		throw new Error(
			`CEP debug port ${port} is still bound after ${timeoutMs}ms — ` +
				"the previous CEPHtmlEngine has not exited; a reopen would fail bind()",
		);
	}
};

/**
 * In-page probe for keep-alive park state (Issue #922). Keep-alive
 * modeless surfaces (#918/#920) hide `documentElement` instead of
 * closing, so a live CDP target no longer implies an open dialog — fold
 * this conjunct into DOM probes or check `surfaceVisibility` directly.
 */
export const SURFACE_VISIBLE_PROBE = `document.documentElement.style.visibility !== "hidden"`;

export type SurfaceVisibility = "visible" | "parked" | "unknown";

/**
 * Classify a live surface's keep-alive state over its own CDP endpoint.
 * `parked` means the surface hid itself and awaits refocus; `unknown`
 * means the probe could not run (mid-navigation, dead target) — callers
 * deciding whether a close settled must treat it conservatively.
 */
export const surfaceVisibility = async (
	surface: LiveSurface,
	timeoutMs = 5_000,
): Promise<SurfaceVisibility> => {
	const wsUrl = surface.target.webSocketDebuggerUrl;
	if (!wsUrl) return "unknown";
	let conn: Cdp | null = null;
	try {
		conn = await connect(wsUrl);
		const visible = await conn.evaluate(SURFACE_VISIBLE_PROBE, timeoutMs);
		return visible ? "visible" : "parked";
	} catch {
		return "unknown";
	} finally {
		conn?.close();
	}
};

/** All live page targets across the given ports. */
export const listLiveSurfaces = async (
	surfaces: SurfaceRef[],
): Promise<LiveSurface[]> => {
	const live: LiveSurface[] = [];
	for (const surface of surfaces) {
		let targets: CdpTarget[];
		try {
			targets = await listTargets(surface.port);
		} catch {
			continue; // surface not open — expected for pooled dialogs
		}
		const target = targets.find(
			(t) => t.type === "page" && Boolean(t.webSocketDebuggerUrl),
		);
		if (target) {
			live.push({ ...surface, target });
		}
	}
	return live;
};
