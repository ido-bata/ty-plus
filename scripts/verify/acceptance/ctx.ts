/**
 * E2E run context (Issue #108).
 *
 * Ties surface discovery, CDP connections, ExtendScript evaluation, and
 * managed-root file access into the helpers scenario cases use. Everything
 * a case needs to prove "the feature actually did the thing" is reachable
 * from here: DOM state, persisted files, and AE-side state via evalScript.
 */
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { type Cdp, connect } from "./cdp";
import {
	findDebugFile,
	type LiveSurface,
	listLiveSurfaces,
	parseDebugFile,
	type SurfaceRef,
} from "./ui/surfaces";

const sleep = (ms: number): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, ms));

export type HostDialogEvent = {
	/** Caller-supplied stage label, e.g. "download-confirm". */
	stage: string;
	accept: boolean;
	dismissed: boolean;
	elapsedMs?: number;
	button?: string;
	reason?: string;
	at: string;
};

export type E2EOptions = {
	extensionDir: string;
	managedRoot?: string;
	/** Real (non-sandbox) managed root — used to locate the hosting AE app. */
	realManagedRoot?: string;
	evidenceDir: string;
};

export class E2EContext {
	readonly options: E2EOptions;
	private surfaceCache: SurfaceRef[] | null = null;
	private liveCache: LiveSurface[] | null = null;
	private connections = new Map<string, Cdp>();
	/**
	 * Rescue events recorded during a case (Issue #1061): retries,
	 * re-opens, and re-polls that let a step succeed after an initial
	 * failure. `run.ts` drains these into a failing `no-rescue-retries`
	 * check so a rescued step can never count as a clean PASS — the
	 * underlying flake is the defect under test.
	 */
	private rescues: string[] = [];
	/**
	 * Unresolved native host-modal expectations. A case calls
	 * `expectHostDialog()` immediately before dispatching an action that
	 * raises a host `confirm()`/`alert()`; `dismissHostConfirmDialog`
	 * resolves one on every successful dismissal. `run.ts` teardown may
	 * auto-dismiss a leftover modal ONLY while an expectation is
	 * unresolved — a modal this run cannot attribute to its own trigger
	 * is never touched (Issue #1061).
	 */
	private pendingHostDialogs = 0;
	/**
	 * Host-modal dismissal events recorded during a case (Issue #1061):
	 * every `dismissHostConfirmDialog` call appends one entry with its
	 * stage label, accept mode, outcome and elapsed time. `run.ts`
	 * drains these into per-case `*-host-dialogs.json` evidence so the
	 * confirm wait and the completion-alert wait are measured and
	 * reported as distinct stages instead of one opaque modal delay.
	 */
	private hostDialogEvents: HostDialogEvent[] = [];

	constructor(options: E2EOptions) {
		this.options = options;
	}

	expectHostDialog(): void {
		this.pendingHostDialogs += 1;
	}

	resolveHostDialog(): void {
		this.pendingHostDialogs = Math.max(0, this.pendingHostDialogs - 1);
	}

	pendingHostDialogCount(): number {
		return this.pendingHostDialogs;
	}

	noteHostDialogEvent(event: Omit<HostDialogEvent, "at">): void {
		this.hostDialogEvents.push({ ...event, at: new Date().toISOString() });
	}

	/** Returns and clears the host-dialog events recorded since the last drain. */
	drainHostDialogEvents(): HostDialogEvent[] {
		const drained = this.hostDialogEvents;
		this.hostDialogEvents = [];
		return drained;
	}

	noteRescue(message: string): void {
		this.rescues.push(message);
	}

	/** Returns and clears the rescue events recorded since the last drain. */
	drainRescues(): string[] {
		const drained = this.rescues;
		this.rescues = [];
		return drained;
	}

	async surfaces(): Promise<SurfaceRef[]> {
		if (!this.surfaceCache) {
			const debugPath = await findDebugFile(this.options.extensionDir);
			this.surfaceCache = await parseDebugFile(debugPath);
		}
		return this.surfaceCache;
	}

	async liveSurfaces(): Promise<LiveSurface[]> {
		if (!this.liveCache) {
			this.liveCache = await listLiveSurfaces(await this.surfaces());
		}
		return this.liveCache;
	}

	/**
	 * Drop the cached live-surface list and re-enumerate CDP targets.
	 * Surfaces whose CEPHtmlEngine respawned mid-run hold a stale
	 * `webSocketDebuggerUrl` in the cache; sandbox activation reloads
	 * every surface and must probe the post-reload targets, not the
	 * pre-reload ones.
	 */
	async refreshLiveSurfaces(): Promise<LiveSurface[]> {
		this.liveCache = await listLiveSurfaces(await this.surfaces());
		return this.liveCache;
	}

	async requireSurface(match: {
		surfaceId?: string;
		extensionId?: string;
		port?: number;
		kind?: string;
	}): Promise<LiveSurface> {
		const live = await this.liveSurfaces();
		const found = live.find(
			(s) =>
				(match.surfaceId === undefined || s.surfaceId === match.surfaceId) &&
				(match.extensionId === undefined ||
					s.extensionId === match.extensionId) &&
				(match.port === undefined || s.port === match.port) &&
				(match.kind === undefined || s.kind === match.kind),
		);
		if (!found) {
			const known = live.map((s) => `${s.surfaceId}@${s.port}`).join(", ");
			throw new Error(
				`surface not live: ${JSON.stringify(match)} (live: ${known || "none"})`,
			);
		}
		return found;
	}

	async cdp(surface: LiveSurface): Promise<Cdp> {
		// Cache per CDP target, not per extension: closing a modeless surface
		// (Page.close / window.close) destroys the target, and reopening spawns
		// a fresh one with a new webSocketDebuggerUrl. Keying by extensionId
		// would hand back a dead socket after any close → reopen cycle.
		const key =
			surface.target.id ??
			surface.target.webSocketDebuggerUrl ??
			surface.extensionId;
		const cached = this.connections.get(key);
		if (cached) return cached;
		const wsUrl = surface.target.webSocketDebuggerUrl;
		if (!wsUrl) throw new Error(`no websocket for ${surface.extensionId}`);
		const conn = await connect(wsUrl);
		this.connections.set(key, conn);
		return conn;
	}

	/** Evaluate JS inside a surface's DOM context. */
	async evalJs(surface: LiveSurface, expression: string, timeoutMs?: number) {
		const conn = await this.cdp(surface);
		return conn.evaluate(expression, timeoutMs);
	}

	/** Evaluate ExtendScript inside After Effects via the surface's CSInterface. */
	async evalScript(
		surface: LiveSurface,
		script: string,
		timeoutMs = 60_000,
	): Promise<string> {
		// CSInterface.js loads asynchronously after navigation; a surface that
		// was just (re)loaded can evaluate before the global exists. Wait for
		// it in-page so callers do not have to race panel boot. The wait is
		// bounded below the CDP timeout so a missing global still surfaces as
		// "e2e-error:" rather than a client-side timeout.
		const waitMs = Math.min(20_000, Math.max(2_000, timeoutMs - 10_000));
		const out = await this.evalJs(
			surface,
			`(async () => {
				const deadline = Date.now() + ${waitMs};
				while (typeof CSInterface === "undefined" && Date.now() < deadline) {
					await new Promise((r) => setTimeout(r, 250));
				}
				try {
					const cs = new CSInterface();
					return await new Promise((res) =>
						cs.evalScript(${JSON.stringify(script)}, (v) => res(String(v))));
				} catch (e) {
					return "e2e-error:" + String(e);
				}
			})()`,
			timeoutMs,
		);
		return String(out ?? "");
	}

	/** Convenience: evalScript on the primary panel. */
	async evalScriptOnPanel1(script: string, timeoutMs?: number) {
		const panel = await this.requireSurface({ surfaceId: "panel-1" });
		return this.evalScript(panel, script, timeoutMs);
	}

	managedRoot(): string {
		if (this.options.managedRoot) return this.options.managedRoot;
		throw new Error("managedRoot not configured — pass --managed-root");
	}

	managedPath(...segments: string[]): string {
		return path.join(this.managedRoot(), ...segments);
	}

	async readManagedText(...segments: string[]): Promise<string | null> {
		try {
			return await readFile(this.managedPath(...segments), "utf8");
		} catch {
			return null;
		}
	}

	async readManagedJson<T = unknown>(...segments: string[]): Promise<T | null> {
		const text = await this.readManagedText(...segments);
		if (text === null) return null;
		try {
			return JSON.parse(text) as T;
		} catch {
			return null;
		}
	}

	async writeEvidence(name: string, data: unknown): Promise<string> {
		const file = path.join(this.options.evidenceDir, name);
		await mkdir(path.dirname(file), { recursive: true });
		await writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
		return file;
	}

	async screenshot(surface: LiveSurface, name: string): Promise<string> {
		const file = path.join(this.options.evidenceDir, `${name}.png`);
		const conn = await this.cdp(surface);
		await conn.screenshot(file);
		return file;
	}

	/**
	 * Guard against destructive operations on a path that is not a ty-plus
	 * managed root. A mistyped `--managed-root` once caused the runner to
	 * `rm -rf` the shared Adobe settings directory on Windows; require the
	 * basename `ty-plus` or at least one known managed subdirectory before
	 * any `rm`/`cp` that can overwrite user data.
	 */
	async assertManagedRootSafe(): Promise<void> {
		const root = this.managedRoot();
		if (path.basename(root) === "ty-plus") return;
		const markers = [
			"settings",
			"presets",
			"workspaces",
			"styles",
			"widgets",
			"cache",
		];
		let entries: string[] = [];
		try {
			entries = await readdir(root);
		} catch {
			entries = [];
		}
		if (markers.some((m) => entries.includes(m))) return;
		throw new Error(
			`refusing destructive managed-root operation on ${root}: ` +
				"basename is not 'ty-plus' and no managed subdirectory found",
		);
	}

	/**
	 * Snapshot the managed root so destructive cases can restore it.
	 */
	async snapshotManagedRoot(snapshotDir: string): Promise<void> {
		await rm(snapshotDir, { recursive: true, force: true });
		await mkdir(snapshotDir, { recursive: true });
		// The product writes files via tmp+rename, so a `*.tmp-*` file can
		// vanish between readdir and lstat mid-copy (ENOENT), and live
		// writers can hold transient locks (EPERM/EACCES/EBUSY). The
		// snapshot is a point-in-time copy, so retry the whole copy.
		const transient = new Set([
			"ENOENT",
			"EPERM",
			"EACCES",
			"EBUSY",
			"ENOTEMPTY",
		]);
		const maxAttempts = 4;
		let lastError: unknown;
		for (let attempt = 1; attempt <= maxAttempts; attempt++) {
			try {
				await cp(this.managedRoot(), snapshotDir, { recursive: true });
				return;
			} catch (error) {
				lastError = error;
				const code = (error as NodeJS.ErrnoException)?.code;
				if (!code || !transient.has(code) || attempt === maxAttempts) {
					throw error;
				}
				await sleep(500 * attempt);
			}
		}
		throw lastError;
	}

	/**
	 * Restore the managed root from a snapshot. Live panels keep watchers
	 * and writers open on files under the root, so on Windows `rm`/`cp`
	 * can hit transient EPERM/EACCES/EBUSY locks. Retry with backoff; the
	 * operation is idempotent (`force: true` on both sides).
	 */
	async restoreManagedRoot(snapshotDir: string): Promise<void> {
		await this.assertManagedRootSafe();
		const root = this.managedRoot();
		// EEXIST: a live panel watcher can recreate the managed root between
		// `rm` and `cp`, so the copy's own mkdir collides with the fresh dir.
		const transient = new Set([
			"EPERM",
			"EACCES",
			"EBUSY",
			"ENOTEMPTY",
			"EEXIST",
		]);
		const maxAttempts = 10;
		let lastError: unknown;
		for (let attempt = 1; attempt <= maxAttempts; attempt++) {
			try {
				// Give watchers a beat to release handles before the swap.
				if (attempt > 1) await sleep(500 * attempt);
				await rm(root, {
					recursive: true,
					force: true,
					maxRetries: 5,
					retryDelay: 250,
				});
				await cp(snapshotDir, root, { recursive: true });
				return;
			} catch (error) {
				lastError = error;
				const code = (error as NodeJS.ErrnoException)?.code;
				if (!code || !transient.has(code) || attempt === maxAttempts) {
					throw error;
				}
			}
		}
		throw lastError;
	}

	async close(): Promise<void> {
		for (const conn of this.connections.values()) {
			conn.close();
		}
		this.connections.clear();
	}
}
