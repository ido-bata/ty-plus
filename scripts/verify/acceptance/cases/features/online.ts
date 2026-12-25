/**
 * Online surfaces suite (Issue #784; matrix UC-F01, UC-F02, UC-F04, UC-F05,
 * UC-E07).
 *
 * Covers the operation units that had zero e2e coverage (product-model §2
 * "更新/通知"): the preset-library dialog, the notification center, and the
 * Settings → Updates section.
 *
 * Environment honesty:
 * - UC-F01 has two cases: the first asserts browse chrome (search, view
 *   switch, degraded empty state); the second drives the live
 *   download → local catalog → AE execution leg and needs a reachable
 *   catalog gateway.
 * - UC-F02 seeds `cache/notifications.json` inside the managed-root
 *   snapshot so list/detail/read-state round-trips are deterministic and
 *   offline-safe. Remote sync is only asserted to reach a settled state.
 * - UC-F04/F05 hit the real GitHub Releases / notification feeds. Both
 *   accept the degraded terminal states (`unavailable` / empty list) —
 *   the check proves the fetch path runs and resolves, not that the
 *   network was up.
 * - UC-E07 persists `ui.updateChannel` through the same settings write
 *   path the dialog uses; verified at the file level inside a snapshot.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";

import type { E2EContext } from "../../ctx";
import { check, type E2ECase } from "../../report";
import { dismissHostConfirmDialog } from "../../ui/host-dialog";
import {
	type LiveSurface,
	listLiveSurfaces,
	SURFACE_VISIBLE_PROBE,
} from "../../ui/surfaces";
import { resolveLocaleKey, surfaceLang, templateAffixes } from "../core/i18n";
import { openPresetCatalog, runPresetFromCatalog } from "../core/journey";
import { openSettingsDialog } from "../core/settings";
import {
	closeLiveSurface,
	closeSurfaceSettled,
	managedFileBytesEqual,
	managedFilePath,
	readManagedFileBytes,
	sleep,
	waitForDom,
	withManagedRootSnapshot,
} from "../shared";

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/**
 * Open a workspace shell tool dialog (`presetLibrary` / `messages` /
 * `settings`) via the panel-1 status-bar button. Same retry discipline as
 * `openSettingsDialog`: the button can exist before React attaches its
 * delegated handler, so the click is re-issued until the pooled surface
 * mounts.
 */
const openWorkspaceToolDialog = async (
	ctx: E2EContext,
	kind: string,
	surfaceId: string,
	timeoutMs = 90_000,
): Promise<LiveSurface | null> => {
	const panel = await ctx.requireSurface({ surfaceId: "panel-1" });
	const deadline = Date.now() + timeoutMs;
	let rounds = 0;
	while (Date.now() < deadline) {
		rounds += 1;
		await ctx.evalJs(
			panel,
			`(() => {
				const btn = document.querySelector(
					'[data-ws-action="open-dialog"][data-dialog-kind="${kind}"]'
				);
				if (!btn) return "no-button";
				btn.click();
				return "clicked";
			})()`,
		);
		// Pooled-surface spawn is a coin flip on the host (ae-a8n#483
		// family): a click landing while a spawn is in flight is dropped,
		// so each round needs a full spawn window before re-clicking —
		// the previous 6s inner wait produced attempts faster than the
		// engine could mount and never recovered a dropped open.
		const innerDeadline = Date.now() + 15_000;
		while (Date.now() < innerDeadline && Date.now() < deadline) {
			await sleep(700);
			const live = await listLiveSurfaces(await ctx.surfaces());
			const dialog = live.find((s) => s.surfaceId === surfaceId);
			if (dialog) {
				// Parked keep-alive surfaces keep their DOM — only a visible
				// one counts as the reopened dialog (#922).
				const mounted = await waitForDom(
					ctx,
					dialog,
					`(${SURFACE_VISIBLE_PROBE}) &&
						(document.body ? document.body.innerHTML.length > 500 : false)`,
					10_000,
				);
				if (mounted) {
					if (rounds > 1) {
						ctx.noteRescue(`${surfaceId} open needed ${rounds} click rounds`);
					}
					return dialog;
				}
			}
		}
	}
	return null;
};

/** Close a pooled modeless surface by surfaceId and wait out re-open retries. */
const closeDialogBySurfaceId = async (
	ctx: E2EContext,
	surfaceId: string,
): Promise<void> => {
	await closeSurfaceSettled(
		ctx,
		(s) => s.surfaceId === surfaceId,
		(s) => closeLiveSurface(ctx, s),
	);
};

/**
 * Click a settings sidebar item until its section mounts. The dialog body
 * mounts one frame after the surface goes live and React attaches handlers
 * asynchronously — a single click can land before hydration and silently
 * no-op (observed as UC-F04/E07 "section missing" flakes right after open).
 */
const openSettingsSection = async (
	ctx: E2EContext,
	dialog: LiveSurface,
	sectionId: string,
	timeoutMs = 20_000,
): Promise<boolean> => {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		await ctx.evalJs(
			dialog,
			`(() => {
				const sec = document.querySelector('[data-settings-sidebar-section="${sectionId}"]');
				if (sec) return "mounted";
				const tab = document.querySelector('[data-settings-sidebar-item="${sectionId}"]');
				if (tab) tab.click();
				return tab ? "clicked" : "no-tab";
			})()`,
		);
		const mounted = await waitForDom(
			ctx,
			dialog,
			`Boolean(document.querySelector('[data-settings-sidebar-section="${sectionId}"]'))`,
			2_000,
		);
		if (mounted) return true;
		await sleep(500);
	}
	return false;
};

const readNotificationStore = async (
	ctx: E2EContext,
): Promise<{
	items?: { notificationId?: string }[];
	readAtById?: Record<string, string>;
} | null> => {
	const text = await ctx.readManagedText("cache", "notifications.json");
	if (text === null) return null;
	try {
		return JSON.parse(text) as {
			items?: { notificationId?: string }[];
			readAtById?: Record<string, string>;
		};
	} catch {
		return null;
	}
};

type NotificationFixture = {
	notificationId: string;
	name: string;
	summary: string;
	publishedAt: string;
};

const NOTIFICATION_FIXTURES: NotificationFixture[] = [
	{
		notificationId: "e2e-n1-alpha",
		name: "E2E Alpha Notice",
		summary: "first fixture notification",
		publishedAt: "2026-01-01T00:00:00.000Z",
	},
	{
		notificationId: "e2e-n2-beta",
		name: "E2E Beta Notice",
		summary: "second fixture notification",
		publishedAt: "2026-01-02T00:00:00.000Z",
	},
];

const writeNotificationStore = async (
	ctx: E2EContext,
	store: {
		items: NotificationFixture[];
		readAtById: Record<string, string>;
	},
): Promise<void> => {
	await mkdir(ctx.managedPath("cache"), { recursive: true });
	await writeFile(
		ctx.managedPath("cache", "notifications.json"),
		`${JSON.stringify(store, null, 2)}\n`,
		"utf8",
	);
};

/** Poll the notifications file until `readAtById[id]` matches `want`. */
const waitForReadState = async (
	ctx: E2EContext,
	id: string,
	want: "read" | "unread",
	timeoutMs = 15_000,
): Promise<boolean> => {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const store = await readNotificationStore(ctx);
		const has = Boolean(store?.readAtById?.[id]);
		if ((want === "read") === has) return true;
		await sleep(600);
	}
	return false;
};

// ---------------------------------------------------------------------------
// cases
// ---------------------------------------------------------------------------

/**
 * UC-F01 pins the exact catalog entry under test — the official
 * `work-area` script (services/catalog/contents/work-area/entry.json,
 * revision 1). Selecting "any script row" would let an unrelated entry
 * satisfy the case; the contentId, revision, byte size, and sha256 below
 * are the wire contract the download must reproduce exactly.
 */
const UC_F01_CATALOG_ID = "work-area";
const UC_F01_FILE_SIZE = 2541;
const UC_F01_FILE_SHA256 =
	"00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98";

export const onlineCases: E2ECase[] = [
	{
		uc: "UC-F02",
		title:
			"notification center: seeded list → detail auto-marks read → toggle persists to cache",
		async run(ctx: E2EContext) {
			const checks: ReturnType<typeof check>[] = [];
			const storePath = managedFilePath(ctx, "cache", "notifications.json");
			const beforeBytes = await readManagedFileBytes(
				ctx,
				"cache",
				"notifications.json",
			);

			await withManagedRootSnapshot(ctx, "uc-f02-notifications", async () => {
				await writeNotificationStore(ctx, {
					items: NOTIFICATION_FIXTURES,
					readAtById: {},
				});

				let dialog: LiveSurface | null = null;
				try {
					dialog = await openWorkspaceToolDialog(
						ctx,
						"messages",
						"dialog-messages",
					);
					checks.push(
						check(
							"dialog-messages surface opened",
							Boolean(dialog),
							dialog ? `port=${dialog.port}` : "not live",
						),
					);
					if (!dialog) return;

					// List view renders both fixture rows.
					const listed = await waitForDom(
						ctx,
						dialog,
						`document.querySelectorAll('[data-notification-id]').length >= 2`,
						30_000,
					);
					const listState = (await ctx.evalJs(
						dialog,
						`(() => ({
							count: document.querySelectorAll('[data-notification-id]').length,
							names: [...document.querySelectorAll('[data-notification-id]')]
								.map((b) => (b.closest('li')?.textContent ?? '').slice(0, 80)),
						}))()`,
					)) as { count?: number; names?: string[] };
					checks.push(
						check(
							"notification list renders seeded items",
							Boolean(listed) &&
								(listState.names ?? []).some((n) =>
									n.includes("E2E Alpha Notice"),
								),
							`count=${listState.count} listed=${Boolean(listed)}`,
						),
					);

					// Open the first fixture → detail view; opening auto-marks read.
					await ctx.evalJs(
						dialog,
						`(() => {
							const btn = document.querySelector(
								'[data-notification-id="e2e-n1-alpha"]');
							if (btn) btn.click();
							return Boolean(btn);
						})()`,
					);
					const detailTitle = await waitForDom(
						ctx,
						dialog,
						`(() => {
							const h1 = document.querySelector(
								'[data-surface-id="dialog-messages"] h1');
							return h1 && h1.textContent.includes('E2E Alpha Notice')
								? h1.textContent : null;
						})()`,
						20_000,
					);
					checks.push(
						check(
							"detail view shows selected notification",
							Boolean(detailTitle),
							String(detailTitle ?? "no detail title"),
						),
					);

					const markedRead = await waitForReadState(
						ctx,
						"e2e-n1-alpha",
						"read",
					);
					checks.push(
						check(
							"opening detail persisted read state to cache/notifications.json",
							markedRead,
							`readAtById.e2e-n1-alpha=${markedRead}`,
						),
					);

					// Toggle read → unread via the detail header button
					// (`aria-pressed` reflects read state; locale-free hook).
					const toggledOff = await ctx.evalJs(
						dialog,
						`(() => {
							const btn = document.querySelector(
								'[data-surface-id="dialog-messages"] button[aria-pressed="true"]');
							if (!btn) return "missing-toggle";
							btn.click();
							return "clicked";
						})()`,
					);
					const unmarked = await waitForReadState(
						ctx,
						"e2e-n1-alpha",
						"unread",
					);
					checks.push(
						check(
							"mark-unread toggle persisted to cache",
							toggledOff === "clicked" && unmarked,
							`click=${String(toggledOff)} persisted=${unmarked}`,
						),
					);

					// Toggle back to read for a full round-trip.
					await ctx.evalJs(
						dialog,
						`(() => {
							const btn = document.querySelector(
								'[data-surface-id="dialog-messages"] button[aria-pressed="false"]');
							if (btn) btn.click();
							return Boolean(btn);
						})()`,
					);
					const remarked = await waitForReadState(ctx, "e2e-n1-alpha", "read");
					checks.push(
						check(
							"mark-read toggle persisted to cache",
							remarked,
							`persisted=${remarked}`,
						),
					);

					// Back to list via the localized back button.
					const lang = await surfaceLang(ctx, dialog);
					const backLabel = await resolveLocaleKey(
						lang,
						"online:notificationCenter.backToList",
					);
					if (backLabel) {
						await ctx.evalJs(
							dialog,
							`(() => {
								const btn = [...document.querySelectorAll('button')].find(
									(b) => b.getAttribute('aria-label') === ${JSON.stringify(backLabel)});
								if (btn) btn.click();
								return Boolean(btn);
							})()`,
						);
					}
					const backToList = await waitForDom(
						ctx,
						dialog,
						`document.querySelectorAll('[data-notification-id]').length >= 2`,
						15_000,
					);
					checks.push(
						check(
							"back navigation returns to notification list",
							Boolean(backToList),
							`listItems=${backToList ? "restored" : "missing"}`,
						),
					);
				} finally {
					await closeDialogBySurfaceId(ctx, "dialog-messages");
				}
			});
			const restored = await readManagedFileBytes(
				ctx,
				"cache",
				"notifications.json",
			);
			checks.push(
				check(
					"cache/notifications.json restored after case",
					managedFileBytesEqual(restored, beforeBytes),
					`${storePath} ${restored?.length ?? 0} bytes (before=${beforeBytes?.length ?? "absent"})`,
				),
			);
			return {
				detail: "list/detail/read-state round-trip on seeded cache",
				checks,
				evidence: [storePath],
			};
		},
	},
	{
		uc: "UC-F01",
		title:
			"preset library: surface chrome, search field, view-mode switch, degraded empty state",
		async run(ctx: E2EContext) {
			const checks: ReturnType<typeof check>[] = [];
			let dialog: LiveSurface | null = null;
			try {
				dialog = await openWorkspaceToolDialog(
					ctx,
					"presetLibrary",
					"dialog-preset-library",
				);
				checks.push(
					check(
						"dialog-preset-library surface opened",
						Boolean(dialog),
						dialog ? `port=${dialog.port}` : "not live",
					),
				);
				if (!dialog) return { detail: "surface did not open", checks };

				const mounted = await waitForDom(
					ctx,
					dialog,
					`Boolean(document.querySelector('section[data-online-preset-library]'))`,
					30_000,
				);
				checks.push(
					check(
						"preset library root mounted",
						Boolean(mounted),
						String(mounted).slice(0, 80),
					),
				);

				// Chrome: search input + 3-way view toggle (gallery/cards/list).
				const chrome = (await ctx.evalJs(
					dialog,
					`(() => {
						const root = document.querySelector('[data-online-preset-library]');
						if (!root) return { root: false };
						return {
							root: true,
							inputs: root.querySelectorAll('input').length,
							viewButtons: root.querySelectorAll('fieldset button[aria-pressed]').length,
						};
					})()`,
				)) as { root?: boolean; inputs?: number; viewButtons?: number };
				checks.push(
					check(
						"search field rendered",
						(chrome.inputs ?? 0) >= 1,
						`inputs=${chrome.inputs}`,
					),
					check(
						"view-mode toggle exposes gallery/cards/list",
						chrome.viewButtons === 3,
						`viewButtons=${chrome.viewButtons}`,
					),
				);

				// Switch to list view via its localized aria-label.
				const lang = await surfaceLang(ctx, dialog);
				const listLabel = await resolveLocaleKey(
					lang,
					"online:catalog.viewList",
				);
				if (listLabel) {
					await ctx.evalJs(
						dialog,
						`(() => {
							const btn = [...document.querySelectorAll(
								'[data-online-preset-library] fieldset button[aria-pressed]')]
								.find((b) => b.getAttribute('aria-label') === ${JSON.stringify(listLabel)});
							if (btn) btn.click();
							return Boolean(btn);
						})()`,
					);
					const listActive = await waitForDom(
						ctx,
						dialog,
						`(() => {
							const btn = [...document.querySelectorAll(
								'[data-online-preset-library] fieldset button[aria-pressed]')]
								.find((b) => b.getAttribute('aria-label') === ${JSON.stringify(listLabel)});
							return btn && btn.getAttribute('aria-pressed') === 'true';
						})()`,
						10_000,
					);
					checks.push(
						check(
							"list view mode activates",
							Boolean(listActive),
							`aria-label=${JSON.stringify(listLabel)}`,
						),
					);
				}

				// Results area: either catalog items or an honest degraded
				// empty state. The empty state must carry the gateway boot
				// reason attribute so operators can tell *why* it is empty.
				const results = await waitForDom(
					ctx,
					dialog,
					`(() => {
						const root = document.querySelector('[data-online-preset-library]');
						if (!root) return null;
						const empty = root.querySelector('[data-online-preset-empty]');
						const cards = root.querySelectorAll('[data-ws-preset-card]').length;
						const table = root.querySelectorAll('table').length;
						if (!empty && cards === 0 && table === 0) return null;
						return {
							empty: Boolean(empty),
							reason: empty?.getAttribute('data-gateway-boot-reason') ?? null,
							cards,
							table,
						};
					})()`,
					45_000,
				);
				const resultState = results as {
					empty?: boolean;
					reason?: string | null;
					cards?: number;
					table?: number;
				} | null;
				checks.push(
					check(
						"results area settles (items or degraded empty state)",
						Boolean(resultState),
						JSON.stringify(resultState ?? "no results region"),
					),
				);
				if (resultState?.empty) {
					checks.push(
						check(
							"degraded empty state exposes gateway boot reason",
							typeof resultState.reason === "string",
							`reason=${JSON.stringify(resultState.reason)}`,
						),
					);
				}
				return {
					detail:
						"browse chrome verified; download→catalog leg needs live gateway (deferred)",
					checks,
				};
			} finally {
				await closeDialogBySurfaceId(ctx, "dialog-preset-library");
			}
		},
	},
	{
		uc: "UC-F01",
		title:
			"preset library: live catalog script download → presets.json → AE work-area run",
		async run(ctx: E2EContext) {
			const checks: ReturnType<typeof check>[] = [];
			const presetsJsonPath = managedFilePath(ctx, "presets", "presets.json");
			let dialog: LiveSurface | null = null;
			let presetsDialog: LiveSurface | null = null;
			try {
				await withManagedRootSnapshot(
					ctx,
					"uc-f01-online-install",
					async () => {
						// Fresh isolated state: the snapshot restores the managed
						// root after the case, but a pre-existing work-area
						// registration inside it would let the download leg pass
						// without exercising anything. Drop any stale row now —
						// the restore puts the original bytes back regardless.
						const presetsDoc = await ctx.readManagedJson<{
							presets?: Array<Record<string, unknown>>;
						}>("presets", "presets.json");
						const kept = (presetsDoc?.presets ?? []).filter((p) => {
							const data = p.data as Record<string, unknown> | undefined;
							return data?.sourceCatalogId !== UC_F01_CATALOG_ID;
						});
						if (kept.length !== (presetsDoc?.presets ?? []).length) {
							await writeFile(
								presetsJsonPath,
								JSON.stringify({ ...presetsDoc, presets: kept }, null, "\t"),
							);
						}

						dialog = await openWorkspaceToolDialog(
							ctx,
							"presetLibrary",
							"dialog-preset-library",
						);
						checks.push(
							check(
								"dialog-preset-library surface opened",
								Boolean(dialog),
								dialog ? `port=${dialog.port}` : "not live",
							),
						);
						if (!dialog) return;

						const mounted = await waitForDom(
							ctx,
							dialog,
							`Boolean(document.querySelector('section[data-online-preset-library]'))`,
							30_000,
						);
						checks.push(
							check(
								"preset library root mounted",
								Boolean(mounted),
								String(mounted).slice(0, 80),
							),
						);
						if (!mounted) return;

						// Cards view renders the category badge (gallery view does
						// not), which is how the case picks a script row.
						const libLang = await surfaceLang(ctx, dialog);
						const viewCardsLabel = await resolveLocaleKey(
							libLang,
							"online:catalog.viewCards",
						);
						if (viewCardsLabel) {
							await ctx.evalJs(
								dialog,
								`(() => {
								const btn = [...document.querySelectorAll(
									'[data-online-preset-library] fieldset button[aria-pressed]')]
									.find((b) => b.getAttribute('aria-label') === ${JSON.stringify(viewCardsLabel)});
								if (btn) btn.click();
								return Boolean(btn);
							})()`,
							);
							await waitForDom(
								ctx,
								dialog,
								`(() => {
								const btn = [...document.querySelectorAll(
									'[data-online-preset-library] fieldset button[aria-pressed]')]
									.find((b) => b.getAttribute('aria-label') === ${JSON.stringify(viewCardsLabel)});
								return btn && btn.getAttribute('aria-pressed') === 'true';
							})()`,
								10_000,
							);
						}

						// Wait for catalog items or the degraded empty state.
						const itemsState = (await waitForDom(
							ctx,
							dialog,
							`(() => {
							const root = document.querySelector('[data-online-preset-library]');
							if (!root) return null;
							const empty = root.querySelector('[data-online-preset-empty]');
							const cards = root.querySelectorAll('[data-ws-preset-card]').length;
							if (!empty && cards === 0) return null;
							return {
								empty: Boolean(empty),
								reason: empty?.getAttribute('data-gateway-boot-reason') ?? null,
								cards,
							};
						})()`,
							60_000,
						)) as {
							empty?: boolean;
							reason?: string | null;
							cards?: number;
						} | null;
						checks.push(
							check(
								"live catalog items rendered",
								Boolean(itemsState) && (itemsState?.cards ?? 0) > 0,
								JSON.stringify(itemsState ?? "no results region"),
							),
						);
						if (!itemsState || (itemsState.cards ?? 0) === 0) return;

						// Pick a loose-file script row. Package rows render
						// PackageActions (localized titles); loose-file rows render
						// DownloadProgressIconButton whose title is the hardcoded
						// English "Download". The category badge only exists in
						// cards/list view and sits as the SPAN sibling of the card
						// title's H3.
						type CatalogCardProbe = {
							id: string;
							badge: string | null;
							downloadTitle: string | null;
						};
						const cards = (await ctx.evalJs(
							dialog,
							`(() => {
							return [...document.querySelectorAll('[data-ws-preset-card]')].map((card) => {
								const h3 = card.querySelector('h3');
								const header = h3 ? h3.parentElement : null;
								const badge = header
									? ([...header.children].find((el) => el.tagName === 'SPAN')?.textContent ?? '').trim() || null
									: null;
								const btn = [...card.querySelectorAll('button')]
									.find((b) => b.title === 'Download' || b.title === 'Already downloaded');
								return {
									id: card.getAttribute('data-ws-preset-card'),
									badge,
									downloadTitle: btn ? btn.getAttribute('title') : null,
								};
							});
						})()`,
						)) as CatalogCardProbe[];
						// Exact entry selection: the card id IS the catalog
						// contentId (mapCatalogSearchItem sets
						// presetId = contentId), so `work-area` names the one
						// official script this case verifies. Fresh state was
						// enforced above, so the Download state is required —
						// an "Already downloaded" row means the purge failed.
						const scriptCard = cards.find((c) => c.id === UC_F01_CATALOG_ID);
						checks.push(
							check(
								"catalog exposes the work-area script entry",
								Boolean(scriptCard),
								`cards=${cards.length} work-area=${scriptCard?.downloadTitle ?? "absent"}`,
							),
						);
						if (!scriptCard) return;
						const presetId = scriptCard.id;
						const freshDownload = scriptCard.downloadTitle === "Download";
						checks.push(
							check(
								"work-area offers a fresh Download action",
								freshDownload,
								`state=${scriptCard.downloadTitle ?? "none"}`,
							),
						);
						if (!freshDownload) return;

						type PresetRow = {
							id?: string;
							type?: string;
							title?: string;
							filePath?: string;
							data?: Record<string, unknown>;
						};
						const waitRow = async (
							timeoutMs: number,
						): Promise<PresetRow | null> => {
							const deadline = Date.now() + timeoutMs;
							while (Date.now() < deadline) {
								const doc = await ctx.readManagedJson<{
									presets?: PresetRow[];
								}>("presets", "presets.json");
								const rows = (doc?.presets ?? []).filter(
									(p) => p.data?.sourceCatalogId === presetId,
								);
								const row = rows[rows.length - 1];
								if (row?.id && row.filePath) return row;
								await sleep(700);
							}
							return null;
						};

						// Do NOT await the click evaluate before dismissing the
						// host modal: downloadAndInstallPreset opens a native
						// confirm() that freezes this CEF renderer's main
						// thread, so the evaluate reply can stay pending past
						// its CDP timeout even though btn.click() already ran
						// (observed live: orphaned confirm + CDP timeout on
						// this exact expression). Race the click against the
						// dismissal instead — the modal only exists because the
						// click fired.
						// Register the host-modal expectation BEFORE dispatching
						// the click: if this case dies between click and
						// dismissal, teardown may still attribute the orphaned
						// confirm to this run and cancel it.
						ctx.expectHostDialog();
						const clickPromise = ctx
							.evalJs(
								dialog,
								`(() => {
									const card = document.querySelector(
										${JSON.stringify(`[data-ws-preset-card="${presetId}"]`)});
									if (!card) return "missing-card";
									const btn = [...card.querySelectorAll("button")]
										.find((b) => b.title === "Download");
									if (!btn) return "missing-download";
									btn.click();
									return "clicked";
								})()`,
							)
							.then(
								(r) => ({ settled: true as const, value: String(r) }),
								(error: unknown) => ({
									settled: true as const,
									value: `error:${error instanceof Error ? error.message : String(error)}`,
								}),
							);
						// Give the click dispatch a moment, then clear the confirm
						// modal so the renderer can answer the evaluate.
						await sleep(3_000);
						const confirmResult = await dismissHostConfirmDialog(ctx, {
							accept: true,
							timeoutMs: 150_000,
							stage: "download-confirm",
						});
						const clickedSettled = await Promise.race([
							clickPromise,
							sleep(15_000).then(() => ({
								settled: false as const,
								value: "evaluate pending after confirm dismissal",
							})),
						]);
						const clicked = clickedSettled.value;
						checks.push(
							check(
								"download action clicked",
								// The confirm modal only exists because btn.click()
								// dispatched the download flow — when the evaluate
								// reply was cut off by the renderer freeze, a
								// dismissed confirm is the stronger evidence.
								clicked === "clicked" ||
									(confirmResult.dismissed &&
										(clicked.startsWith("error:") ||
											clickedSettled.settled === false)),
								`presetId=${presetId} result=${clicked} confirm=${confirmResult.dismissed}`,
							),
						);
						checks.push(
							check(
								"host download confirm accepted",
								confirmResult.dismissed,
								JSON.stringify(confirmResult),
							),
						);
						if (!confirmResult.dismissed) return;

						// The completion alert() is a second #32770 modal raised
						// after the presets.json commit. Both the register and
						// the alert evalScript queue on the same backlogged
						// ExtendScript engine (observed ~60s each on macOS), so
						// run the row wait and the alert dismissal
						// concurrently — serializing them lets the alert's
						// appearance window expire while the row is still
						// queued, and vice versa. The completion alert() is a
						// second host modal this run will raise — register its
						// expectation up front so a mid-flight death still
						// leaves teardown able to attribute it.
						ctx.expectHostDialog();
						const [row, alertResult] = await Promise.all([
							waitRow(180_000),
							dismissHostConfirmDialog(ctx, {
								accept: true,
								timeoutMs: 190_000,
								stage: "completion-alert",
							}),
						]);
						checks.push(
							check(
								"presets.json registered downloaded preset",
								Boolean(row),
								row
									? `id=${row.id} type=${row.type} file=${row.filePath}`
									: `no row with sourceCatalogId=${presetId}`,
							),
						);
						checks.push(
							check(
								"host completion alert dismissed",
								alertResult.dismissed,
								JSON.stringify(alertResult),
							),
						);
						if (!row) return;

						// The downloaded bytes must exist at the registered path
						// AND match the catalog wire contract: the client saves
						// under downloads/<contentId>-r<rev>/<declared file
						// name>, so identity is pinned by extension + byte
						// size + sha256 from entry.json revision 1. A
						// wrong-but-nonempty file must fail here, not later
						// as a confusing AE-side script error.
						let fileBytes: Buffer | null = null;
						try {
							fileBytes = await readFile(row.filePath as string);
						} catch {
							fileBytes = null;
						}
						const fileSize = fileBytes?.length ?? -1;
						const fileName = row.filePath
							? (String(row.filePath).split(/[\\/]/).pop() ?? "")
							: "";
						const fileSha256 = fileBytes
							? createHash("sha256").update(fileBytes).digest("hex")
							: "";
						checks.push(
							check(
								"downloaded script file exists at registered path",
								fileSize > 0,
								`${row.filePath} bytes=${fileSize}`,
							),
						);
						checks.push(
							check(
								"downloaded bytes match catalog size/sha256 (rev 1)",
								fileName === "fit-selection.jsx" &&
									String(row.filePath).includes("work-area-r1") &&
									fileSize === UC_F01_FILE_SIZE &&
									fileSha256 === UC_F01_FILE_SHA256,
								`name=${fileName} bytes=${fileSize} sha256=${fileSha256.slice(0, 12)}…`,
							),
						);
						if (
							fileSize <= 0 ||
							fileSha256 !== UC_F01_FILE_SHA256 ||
							row.type !== "script" ||
							!row.id
						)
							return;

						// AE side: comp + selected layer whose in/out points define
						// the expected work area (2.0s–6.0s of a 10s comp).
						const setup = await ctx.evalScriptOnPanel1(`(function(){
						var p = app.project;
						if (!p) return "no-project";
						for (var i = p.numItems; i >= 1; i--) {
							var it = p.item(i);
							if (it instanceof CompItem && it.name === "TYPlus E2E WorkArea") it.remove();
						}
						var comp = p.items.addComp("TYPlus E2E WorkArea", 160, 90, 1, 10, 30);
						var solid = comp.layers.addSolid([0.2,0.4,0.8], "E2E Solid", comp.width, comp.height, 1, 10);
						solid.inPoint = 2;
						solid.outPoint = 6;
						solid.selected = true;
						try { comp.openInViewer(); } catch (e) {}
						return JSON.stringify({
							comp: comp.name,
							selected: comp.selectedLayers.length,
							ws: comp.workAreaStart,
							wd: comp.workAreaDuration,
						});
					})()`);
						let setupState: {
							selected?: number;
							ws?: number;
							wd?: number;
						} = {};
						try {
							setupState = JSON.parse(String(setup)) as typeof setupState;
						} catch {
							setupState = {};
						}
						checks.push(
							check(
								"AE comp + selected layer ready for work-area run",
								setupState.selected === 1,
								String(setup).slice(0, 200),
							),
						);
						if (setupState.selected !== 1) return;

						// Run the downloaded preset through the local catalog
						// browser — the same path a user takes after install.
						presetsDialog = await openPresetCatalog(ctx);
						const rowSeen = await waitForDom(
							ctx,
							presetsDialog,
							`Boolean(document.querySelector('[data-preset-id="${row.id}"]'))`,
							30_000,
						);
						checks.push(
							check(
								"local catalog lists downloaded preset",
								Boolean(rowSeen),
								`presetId=${row.id}`,
							),
						);
						if (!rowSeen) return;

						const ran = await runPresetFromCatalog(ctx, presetsDialog, row.id);
						checks.push(
							check(
								"catalog Run button clicked",
								ran === "clicked",
								String(ran),
							),
						);
						if (ran !== "clicked") return;

						// fit-selection.jsx sets workAreaStart/workAreaDuration to
						// the selected layer's in/out range (2s–6s), quantized to
						// whole frames. Poll until the side effect lands.
						const workAreaDeadline = Date.now() + 25_000;
						let workArea: { ws?: number; wd?: number } | null = null;
						while (Date.now() < workAreaDeadline) {
							const raw = await ctx.evalScriptOnPanel1(`(function(){
							var p = app.project;
							if (!p) return "";
							for (var i = 1; i <= p.numItems; i++) {
								var it = p.item(i);
								if (it instanceof CompItem && it.name === "TYPlus E2E WorkArea") {
									return it.workAreaStart + "|" + it.workAreaDuration;
								}
							}
							return "";
						})()`);
							const text = String(raw ?? "").trim();
							const [ws, wd] = text.split("|").map(Number);
							if (Number.isFinite(ws) && Number.isFinite(wd)) {
								workArea = { ws, wd };
								if (Math.abs(ws - 2) < 0.15 && Math.abs(wd - 4) < 0.15) break;
							}
							await sleep(700);
						}
						checks.push(
							check(
								"AE work area matches selected layer range (≈2s–6s)",
								Boolean(
									workArea &&
										workArea.ws !== undefined &&
										workArea.wd !== undefined &&
										Math.abs(workArea.ws - 2) < 0.15 &&
										Math.abs(workArea.wd - 4) < 0.15,
								),
								workArea
									? `workAreaStart=${workArea.ws} workAreaDuration=${workArea.wd}`
									: "no work-area reading",
							),
						);
					},
				);
			} finally {
				// Remove the E2E comp so reruns start clean.
				await ctx
					.evalScriptOnPanel1(`(function(){
						var p = app.project;
						if (!p) return "no-project";
						for (var i = p.numItems; i >= 1; i--) {
							var it = p.item(i);
							if (it instanceof CompItem && it.name === "TYPlus E2E WorkArea") it.remove();
						}
						return "cleaned";
					})()`)
					.catch(() => undefined);
				if (presetsDialog) {
					await closeDialogBySurfaceId(ctx, "dialog-presets");
				}
				await closeDialogBySurfaceId(ctx, "dialog-preset-library");
			}
			return {
				detail:
					"live download → presets.json → dialog-presets Run → AE work-area side effect",
				checks,
				evidence: [presetsJsonPath],
			};
		},
	},
	{
		uc: "UC-F04",
		title:
			"settings → Updates: provided surfaces only, feed check reaches a terminal status",
		async run(ctx: E2EContext) {
			const checks: ReturnType<typeof check>[] = [];
			let dialog: LiveSurface | null = null;
			try {
				dialog = await openSettingsDialog(ctx);
				checks.push(
					check(
						"dialog-settings surface opened",
						Boolean(dialog),
						dialog ? `port=${dialog.port}` : "not live",
					),
				);
				if (!dialog) return { detail: "settings dialog did not open", checks };

				// Unprovided-surface contract (Issue #82 / product-model §3.3):
				// the dormant cloud-sync "network" section must not be
				// registered in the settings sidebar at all.
				const networkTab = await ctx.evalJs(
					dialog,
					`Boolean(document.querySelector('[data-settings-sidebar-item="network"]'))`,
				);
				checks.push(
					check(
						"unprovided network/cloud-sync section is not presented",
						networkTab === false,
						`present=${networkTab}`,
					),
				);

				// Navigate to the Updates section (retry the tab click until
				// the section mounts — see openSettingsSection).
				const sectionMounted = await openSettingsSection(ctx, dialog, "update");
				checks.push(
					check(
						"Updates section mounted",
						sectionMounted,
						String(sectionMounted),
					),
				);
				if (!sectionMounted)
					return { detail: "update section missing", checks };

				// Provided surfaces: channel listbox with exactly the 3
				// release channels, a Check-now affordance, and a status line.
				const opened = await ctx.evalJs(
					dialog,
					`(() => {
						const sec = document.querySelector('[data-settings-sidebar-section="update"]');
						const trigger = sec?.querySelector('button[aria-haspopup="listbox"]');
						if (trigger) trigger.click();
						return Boolean(trigger);
					})()`,
				);
				const optionCount = opened
					? await waitForDom(
							ctx,
							dialog,
							`document.querySelectorAll('[role="option"]').length`,
							10_000,
						)
					: 0;
				checks.push(
					check(
						"channel selector offers exactly stable/beta/insider",
						optionCount === 3,
						`options=${optionCount}`,
					),
				);
				// Close the listbox again (Escape or re-click trigger).
				await ctx.evalJs(
					dialog,
					`(() => {
						const sec = document.querySelector('[data-settings-sidebar-section="update"]');
						const trigger = sec?.querySelector('button[aria-haspopup="listbox"]');
						if (trigger) trigger.click();
						return true;
					})()`,
				);

				// Terminal status detection: the check auto-runs on section
				// mount (`runCheck` in UpdateSection). Accept up-to-date /
				// unavailable / update-available — the degraded states prove
				// the fetch path resolved without hanging the dialog.
				const lang = await surfaceLang(ctx, dialog);
				const statusLabels = {
					upToDate: await resolveLocaleKey(lang, "settings:updates.upToDate"),
					unavailable: await resolveLocaleKey(
						lang,
						"settings:updates.unavailable",
					),
					availableTpl: await resolveLocaleKey(
						lang,
						"settings:updates.available",
					),
					checking: await resolveLocaleKey(lang, "settings:updates.checking"),
					notChecked: await resolveLocaleKey(
						lang,
						"settings:updates.notChecked",
					),
				};
				const availableAffix = templateAffixes(statusLabels.availableTpl);
				const statusProbe = `(() => {
					const sec = document.querySelector('[data-settings-sidebar-section="update"]');
					if (!sec) return null;
					return [...sec.querySelectorAll('span')].map((s) => s.textContent ?? '');
				})()`;
				const classify = (texts: string[]): string => {
					for (const t of texts) {
						if (statusLabels.upToDate && t === statusLabels.upToDate)
							return "up-to-date";
						if (statusLabels.unavailable && t === statusLabels.unavailable)
							return "unavailable";
						if (
							availableAffix &&
							t.startsWith(availableAffix.pre) &&
							t.endsWith(availableAffix.post)
						)
							return "update-available";
					}
					return "pending";
				};
				const statusDeadline = Date.now() + 60_000;
				let terminal = "pending";
				while (Date.now() < statusDeadline) {
					const texts = (await ctx.evalJs(dialog, statusProbe)) as
						| string[]
						| null;
					terminal = classify(texts ?? []);
					if (terminal !== "pending") break;
					await sleep(1_000);
				}
				checks.push(
					check(
						"update feed check reaches a terminal status",
						terminal !== "pending",
						`status=${terminal} labels=${JSON.stringify({
							upToDate: statusLabels.upToDate,
							unavailable: statusLabels.unavailable,
						})}`,
					),
				);

				// "Check now" is a provided surface: it must exist as a
				// clickable control inside the Updates section.
				const checkNowLabel = await resolveLocaleKey(
					lang,
					"settings:updates.checkNow",
				);
				const checkNow = checkNowLabel
					? await ctx.evalJs(
							dialog,
							`(() => {
								const sec = document.querySelector('[data-settings-sidebar-section="update"]');
								const btn = [...(sec?.querySelectorAll('button') ?? [])]
									.find((b) => (b.textContent ?? '').includes(${JSON.stringify(checkNowLabel)}));
								if (btn && !btn.disabled) { btn.click(); return 'clicked'; }
								return btn ? 'disabled' : 'missing';
							})()`,
						)
					: "no-label";
				checks.push(
					check(
						"check-now affordance present and clickable",
						checkNow === "clicked",
						`result=${String(checkNow)}`,
					),
				);
				if (checkNow === "clicked") {
					// Re-check resolves to a terminal state again.
					const recheckDeadline = Date.now() + 60_000;
					let recheck = "pending";
					while (Date.now() < recheckDeadline) {
						const texts = (await ctx.evalJs(dialog, statusProbe)) as
							| string[]
							| null;
						recheck = classify(texts ?? []);
						if (recheck !== "pending") break;
						await sleep(1_000);
					}
					checks.push(
						check(
							"manual re-check reaches a terminal status",
							recheck !== "pending",
							`status=${recheck}`,
						),
					);
				}
				return {
					detail: `update check terminal=${terminal}; network-dependent content deferred`,
					checks,
				};
			} finally {
				await closeDialogBySurfaceId(ctx, "dialog-settings");
			}
		},
	},
	{
		uc: "UC-F05",
		title:
			"notification feed: empty cache triggers remote sync and settles to items or empty state",
		async run(ctx: E2EContext) {
			const checks: ReturnType<typeof check>[] = [];
			const storePath = managedFilePath(ctx, "cache", "notifications.json");
			const beforeBytes = await readManagedFileBytes(
				ctx,
				"cache",
				"notifications.json",
			);

			await withManagedRootSnapshot(
				ctx,
				"uc-f05-notification-feed",
				async () => {
					// Empty cache forces the center's auto-sync path
					// (`items.length === 0 → syncRemote`).
					await writeNotificationStore(ctx, { items: [], readAtById: {} });

					let dialog: LiveSurface | null = null;
					try {
						dialog = await openWorkspaceToolDialog(
							ctx,
							"messages",
							"dialog-messages",
						);
						checks.push(
							check(
								"dialog-messages surface opened",
								Boolean(dialog),
								dialog ? `port=${dialog.port}` : "not live",
							),
						);
						if (!dialog) return;

						const lang = await surfaceLang(ctx, dialog);
						const emptyLabel = await resolveLocaleKey(
							lang,
							"online:notificationCenter.empty",
						);
						const loadingLabel = await resolveLocaleKey(
							lang,
							"online:notificationCenter.loading",
						);

						// Settle: remote items rendered OR the localized empty
						// state (offline/degraded feed → cache stays authoritative).
						const settleProbe = `(() => {
						const root = document.querySelector('[data-surface-id="dialog-messages"]');
						if (!root) return null;
						const text = root.textContent ?? '';
						const items = root.querySelectorAll('[data-notification-id]').length;
						return { items, text };
					})()`;
						const deadline = Date.now() + 60_000;
						let settled: "items" | "empty" | "timeout" = "timeout";
						while (Date.now() < deadline) {
							const state = (await ctx.evalJs(dialog, settleProbe)) as {
								items?: number;
								text?: string;
							} | null;
							if (!state) {
								await sleep(1_000);
								continue;
							}
							if ((state.items ?? 0) > 0) {
								settled = "items";
								break;
							}
							const isLoading =
								loadingLabel !== null &&
								(state.text ?? "").includes(loadingLabel);
							const isEmpty =
								emptyLabel !== null && (state.text ?? "").includes(emptyLabel);
							if (isEmpty && !isLoading) {
								settled = "empty";
								break;
							}
							await sleep(1_000);
						}
						checks.push(
							check(
								"notification center settles after feed sync (items or empty)",
								settled !== "timeout",
								`settled=${settled}`,
							),
						);

						// Manual refresh must not wedge the dialog; afterwards the
						// store file must still be valid JSON with an items array.
						const refreshLabel = await resolveLocaleKey(
							lang,
							"online:notificationCenter.refresh",
						);
						if (refreshLabel) {
							await ctx.evalJs(
								dialog,
								`(() => {
								const btn = [...document.querySelectorAll('button')].find(
									(b) => b.getAttribute('aria-label') === ${JSON.stringify(refreshLabel)});
								if (btn && !btn.disabled) { btn.click(); return 'clicked'; }
								return btn ? 'disabled' : 'missing';
							})()`,
							);
						}
						await sleep(3_000);
						const afterRefresh = await readNotificationStore(ctx);
						checks.push(
							check(
								"store remains valid JSON with items array after refresh",
								Array.isArray(afterRefresh?.items),
								`items=${Array.isArray(afterRefresh?.items) ? afterRefresh?.items?.length : "invalid"}`,
							),
						);
					} finally {
						await closeDialogBySurfaceId(ctx, "dialog-messages");
					}
				},
			);
			const restoredBytes = await readManagedFileBytes(
				ctx,
				"cache",
				"notifications.json",
			);
			checks.push(
				check(
					"cache/notifications.json restored after case",
					managedFileBytesEqual(restoredBytes, beforeBytes),
					`${storePath} ${restoredBytes?.length ?? 0} bytes (before=${beforeBytes?.length ?? "absent"})`,
				),
			);
			return {
				detail:
					"feed sync reached a settled state; live feed content needs network",
				checks,
				evidence: [storePath],
			};
		},
	},
	{
		uc: "UC-E07",
		title:
			"update channel change persists ui.updateChannel to settings/app.json",
		async run(ctx: E2EContext) {
			const checks: ReturnType<typeof check>[] = [];
			const appJsonPath = managedFilePath(ctx, "settings", "app.json");
			// Semantic compare: the panel reload after restore may rewrite
			// app.json with identical content, so byte equality is too strict.
			const beforeDoc = await ctx.readManagedJson("settings", "app.json");
			let dialog: LiveSurface | null = null;

			await withManagedRootSnapshot(ctx, "uc-e07-update-channel", async () => {
				try {
					dialog = await openSettingsDialog(ctx);
					checks.push(
						check(
							"dialog-settings surface opened",
							Boolean(dialog),
							dialog ? `port=${dialog.port}` : "not live",
						),
					);
					if (!dialog) return;

					await openSettingsSection(ctx, dialog, "update");
					const sectionMounted = await waitForDom(
						ctx,
						dialog,
						`Boolean(document.querySelector('[data-settings-sidebar-section="update"] button[aria-haspopup="listbox"]'))`,
						15_000,
					);
					checks.push(
						check(
							"Updates section channel selector mounted",
							Boolean(sectionMounted),
							String(sectionMounted).slice(0, 80),
						),
					);
					if (!sectionMounted) return;

					// Read the persisted channel to pick a different target.
					const before = await ctx.readManagedJson<{
						ui?: { updateChannel?: string };
					}>("settings", "app.json");
					const current = before?.ui?.updateChannel ?? "stable";
					const target = current === "beta" ? "insider" : "beta";

					const lang = await surfaceLang(ctx, dialog);
					const targetLabel = await resolveLocaleKey(
						lang,
						`settings:updates.${target}`,
					);
					if (!targetLabel) {
						checks.push(
							check(
								"target channel label resolved",
								false,
								`no settings:updates.${target} for ${lang}`,
							),
						);
						return;
					}

					// Open the listbox and pick the target option by label.
					const picked = await ctx.evalJs(
						dialog,
						`(() => {
							const sec = document.querySelector('[data-settings-sidebar-section="update"]');
							const trigger = sec?.querySelector('button[aria-haspopup="listbox"]');
							if (trigger) trigger.click();
							return Boolean(trigger);
						})()`,
					);
					await waitForDom(
						ctx,
						dialog,
						`document.querySelectorAll('[role="option"]').length === 3`,
						10_000,
					);
					const optionClicked = await ctx.evalJs(
						dialog,
						`(() => {
							const opt = [...document.querySelectorAll('[role="option"]')]
								.find((o) => (o.textContent ?? '').trim() === ${JSON.stringify(targetLabel)});
							if (opt) { opt.click(); return 'clicked'; }
							return 'missing:' + ${JSON.stringify(targetLabel)};
						})()`,
					);
					checks.push(
						check(
							"channel option clicked",
							optionClicked === "clicked" && picked === true,
							`trigger=${String(picked)} option=${String(optionClicked)}`,
						),
					);

					// Settings writes are async; poll app.json for the value.
					let persisted: string | undefined;
					const persistDeadline = Date.now() + 20_000;
					while (Date.now() < persistDeadline) {
						const doc = await ctx.readManagedJson<{
							ui?: { updateChannel?: string };
						}>("settings", "app.json");
						persisted = doc?.ui?.updateChannel;
						if (persisted === target) break;
						await sleep(700);
					}
					checks.push(
						check(
							"ui.updateChannel persisted to settings/app.json",
							persisted === target,
							`before=${current} persisted=${persisted} target=${target}`,
						),
					);
				} finally {
					await closeDialogBySurfaceId(ctx, "dialog-settings");
				}
			});
			const restoredDoc = await ctx.readManagedJson("settings", "app.json");
			checks.push(
				check(
					"settings/app.json restored after case",
					JSON.stringify(restoredDoc) === JSON.stringify(beforeDoc),
					`${appJsonPath} restored=${restoredDoc === null ? "absent" : "present"}`,
				),
			);
			return {
				detail: "channel change → settings persistence round-trip",
				checks,
				evidence: [appJsonPath],
			};
		},
	},
];
