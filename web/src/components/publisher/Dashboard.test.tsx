// @vitest-environment happy-dom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import type {
	CreatorPrincipal,
	PackageCreateRequest,
	PackageListResponse,
	PackageRecord,
	TyPlusManifest,
} from "@ty-plus/catalog";
import { inspectZip } from "@ty-plus/publisher/ingest/zip";
import { buildZip, packageZip } from "@ty-plus/publisher/testkit/zip-builder";
import { afterEach, describe, expect, it, vi } from "vitest";
import sessionFixture from "../../../../docs/architecture/catalog/fixtures/auth-v1/session.principal.json";
import packageDraftFixture from "../../../../docs/architecture/catalog/fixtures/publisher-v1/package.draft.json";
import packagePublishedFixture from "../../../../docs/architecture/catalog/fixtures/publisher-v1/package.published.json";
import packageRevokedFixture from "../../../../docs/architecture/catalog/fixtures/publisher-v1/package.revoked.json";
import packageListFixture from "../../../../docs/architecture/catalog/fixtures/publisher-v1/package-list.response.json";
import type { AuthClient } from "../../lib/api/auth";
import { ApiError } from "../../lib/api/http";
import type { PublisherClient } from "../../lib/api/publisher";
import "../../i18n";
import { Dashboard } from "./Dashboard";

// vitest runs without globals, so @testing-library/react cannot
// auto-register cleanup — unmount explicitly between tests.
afterEach(cleanup);

const TEST_TIMEOUT = 20_000;

// happy-dom renders are slower than the default 5s budget under parallel
// worktree load; give each UI test explicit headroom.
const itTimed = (name: string, fn: () => void | Promise<void>) =>
	it(name, fn, TEST_TIMEOUT);

const PRINCIPAL = sessionFixture.principal as CreatorPrincipal;
const LIST = packageListFixture as PackageListResponse;
const DRAFT = packageDraftFixture as PackageRecord;
const PUBLISHED = packagePublishedFixture as PackageRecord;
const REVOKED = packageRevokedFixture as PackageRecord;

function makeAuth(overrides: Partial<AuthClient> = {}): AuthClient {
	return {
		getSession: vi.fn(async () => PRINCIPAL),
		logout: vi.fn(async () => {}),
		...overrides,
	};
}

function makePublisher(
	impls: Partial<PublisherClient> = {},
): PublisherClient & {
	calls: { method: string; args: unknown[] }[];
} {
	const calls: { method: string; args: unknown[] }[] = [];
	const wrap =
		<K extends keyof PublisherClient>(method: K, fn: PublisherClient[K]) =>
		(...args: unknown[]) => {
			calls.push({ method, args });
			return (fn as (...a: unknown[]) => unknown)(...args);
		};
	return {
		calls,
		listPackages: wrap(
			"listPackages",
			(impls.listPackages ??
				(async () => LIST)) as PublisherClient["listPackages"],
		) as PublisherClient["listPackages"],
		getPackage: wrap(
			"getPackage",
			(impls.getPackage ??
				(async () => DRAFT)) as PublisherClient["getPackage"],
		) as PublisherClient["getPackage"],
		getArchiveManifest: wrap(
			"getArchiveManifest",
			impls.getArchiveManifest ??
				(async () => {
					throw new Error("Unexpected request for the published manifest");
				}),
		) as PublisherClient["getArchiveManifest"],
		createPackage: wrap(
			"createPackage",
			(impls.createPackage ??
				(async () => DRAFT)) as PublisherClient["createPackage"],
		) as PublisherClient["createPackage"],
		uploadArchive: wrap(
			"uploadArchive",
			(impls.uploadArchive ??
				(async () => DRAFT)) as PublisherClient["uploadArchive"],
		) as PublisherClient["uploadArchive"],
		publishPackage: wrap(
			"publishPackage",
			(impls.publishPackage ??
				(async () => PUBLISHED)) as PublisherClient["publishPackage"],
		) as PublisherClient["publishPackage"],
		revokePackage: wrap(
			"revokePackage",
			(impls.revokePackage ??
				(async () => REVOKED)) as PublisherClient["revokePackage"],
		) as PublisherClient["revokePackage"],
		registerGitHubSource: wrap(
			"registerGitHubSource",
			(impls.registerGitHubSource ??
				(async () => DRAFT)) as PublisherClient["registerGitHubSource"],
		) as PublisherClient["registerGitHubSource"],
		createListing: wrap(
			"createListing",
			(impls.createListing ??
				(async () => DRAFT)) as PublisherClient["createListing"],
		) as PublisherClient["createListing"],
		lookupListing: wrap(
			"lookupListing",
			(impls.lookupListing ??
				(async () => ({
					canonicalUrl: "https://example.com/",
					matches: [],
				}))) as PublisherClient["lookupListing"],
		) as PublisherClient["lookupListing"],
		updateListing: wrap(
			"updateListing",
			(impls.updateListing ??
				(async () => DRAFT)) as PublisherClient["updateListing"],
		) as PublisherClient["updateListing"],
		getWorkLinks: wrap(
			"getWorkLinks",
			(impls.getWorkLinks ??
				(async () => ({ items: [] }))) as PublisherClient["getWorkLinks"],
		) as PublisherClient["getWorkLinks"],
		putWorkLinks: wrap(
			"putWorkLinks",
			(impls.putWorkLinks ??
				(async () => ({ items: [] }))) as PublisherClient["putWorkLinks"],
		) as PublisherClient["putWorkLinks"],
		createDispute: wrap(
			"createDispute",
			(impls.createDispute ??
				(async () => ({
					receiptNumber: "DSP-TEST",
					kind: "correction",
					status: "received",
					createdAt: "2026-01-01T00:00:00Z",
				}))) as PublisherClient["createDispute"],
		) as PublisherClient["createDispute"],
	};
}

describe("Dashboard auth guard", () => {
	itTimed(
		"shows Google and GitHub sign-in prompts when unauthenticated",
		async () => {
			const auth = makeAuth({
				getSession: vi.fn(async () => null),
			});
			render(<Dashboard auth={auth} publisher={makePublisher()} />);
			const google = await screen.findByRole("link", {
				name: "Sign in with Google",
			});
			expect(google.getAttribute("href")).toBe(
				"/auth/v1/google/start?returnTo=%2Fdashboard",
			);
			const github = screen.getByRole("link", {
				name: "Sign in with GitHub",
			});
			expect(github.getAttribute("href")).toBe(
				"/auth/v1/github/start?returnTo=%2Fdashboard",
			);
		},
	);

	itTimed(
		"returns to the sign-in prompt when the package list hits 401",
		async () => {
			const publisher = makePublisher({
				listPackages: vi.fn(async () => {
					throw new ApiError(401, "unauthenticated", "No valid session.");
				}),
			});
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			expect(
				await screen.findByRole("link", { name: "Sign in with GitHub" }),
			).toBeTruthy();
		},
	);

	itTimed("surfaces a localized error on 429 rate limiting", async () => {
		const publisher = makePublisher({
			listPackages: vi.fn(async () => {
				throw new ApiError(429, "rate_limited", "slow down");
			}),
		});
		render(<Dashboard auth={makeAuth()} publisher={publisher} />);
		expect(await screen.findByText(/Too many requests/)).toBeTruthy();
	});
});

describe("Dashboard package management", () => {
	itTimed("lists packages with their contract statuses", async () => {
		const publisher = makePublisher();
		render(<Dashboard auth={makeAuth()} publisher={publisher} />);
		expect(await screen.findByText("Grain Overlay")).toBeTruthy();
		expect(screen.getByText("Published")).toBeTruthy();
		expect(screen.getByText("v1.2.0")).toBeTruthy();
		expect(screen.getByText("grain-overlay")).toBeTruthy();
	});

	itTimed("revokes a published package only after attestation", async () => {
		const publisher = makePublisher();
		render(<Dashboard auth={makeAuth()} publisher={publisher} />);
		await screen.findByText("Grain Overlay");

		fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
		const confirm = screen.getByRole("button", {
			name: "Confirm revoke",
		});
		expect((confirm as HTMLButtonElement).disabled).toBe(true);

		fireEvent.click(
			screen.getByRole("checkbox", {
				name: /rights to this content/,
			}),
		);
		expect((confirm as HTMLButtonElement).disabled).toBe(false);

		fireEvent.click(confirm);
		await waitFor(() => {
			expect(
				publisher.calls.some(
					(call) =>
						call.method === "revokePackage" &&
						call.args[0] === "grain-overlay-pack",
				),
			).toBe(true);
		});
		expect(await screen.findByText("Revoked")).toBeTruthy();
	});

	itTimed("syncs and publishes a GitHub release source", async () => {
		const publisher = makePublisher();
		render(<Dashboard auth={makeAuth()} publisher={publisher} />);
		await screen.findByText("Grain Overlay");

		// The source form lives inside a <details> on the published package;
		// scope queries to it so the publish form's identical labels do not
		// collide.
		const repoInput = screen.getByLabelText("Repository (owner/name)");
		const sourceForm = repoInput.closest("form");
		expect(sourceForm).not.toBeNull();
		const form = within(sourceForm as HTMLFormElement);

		fireEvent.change(repoInput, {
			target: { value: "grain-studio/grain-overlay" },
		});
		// The sync endpoint publishes immediately, so the rights attestation
		// is required before submit — same as the publish form.
		fireEvent.click(
			form.getByRole("checkbox", {
				name: "I have the right to distribute this content",
			}),
		);
		fireEvent.click(form.getByRole("button", { name: "Sync & publish" }));
		await waitFor(() => {
			expect(
				publisher.calls.some(
					(call) =>
						call.method === "registerGitHubSource" &&
						call.args[0] === "grain-overlay-pack" &&
						(call.args[1] as { repo?: string }).repo ===
							"grain-studio/grain-overlay",
				),
			).toBe(true);
		});
	});

	itTimed("requires the rights attestation before GitHub sync", async () => {
		const publisher = makePublisher();
		render(<Dashboard auth={makeAuth()} publisher={publisher} />);
		await screen.findByText("Grain Overlay");

		const repoInput = screen.getByLabelText("Repository (owner/name)");
		const sourceForm = repoInput.closest("form") as HTMLFormElement;
		const form = within(sourceForm);
		fireEvent.change(repoInput, {
			target: { value: "grain-studio/grain-overlay" },
		});
		fireEvent.click(form.getByRole("button", { name: "Sync & publish" }));

		expect(
			await form.findByText(
				"Confirm the distribution rights statement to continue.",
			),
		).toBeTruthy();
		expect(
			publisher.calls.filter((call) => call.method !== "listPackages"),
		).toHaveLength(0);
	});

	itTimed("publishes a draft package through the action button", async () => {
		const draftOnly: PackageListResponse = {
			items: [DRAFT],
			total: 1,
			limit: 50,
			offset: 0,
		};
		const publisher = makePublisher({
			listPackages: vi.fn(async () => draftOnly),
		});
		render(<Dashboard auth={makeAuth()} publisher={publisher} />);
		await screen.findByText("Grain Overlay");
		fireEvent.click(screen.getByRole("button", { name: "Publish" }));
		await waitFor(() => {
			expect(
				publisher.calls.some(
					(call) =>
						call.method === "publishPackage" &&
						call.args[0] === "grain-overlay-pack",
				),
			).toBe(true);
		});
	});
});

describe("Dashboard listing edits", () => {
	const listing: NonNullable<PackageRecord["listing"]> = {
		canonicalUrl: "https://example.com/tool",
		relation: "third-party",
		originalAuthor: "Original Author",
		authorUrl: "https://example.com/author",
		presenterName: "Presenter",
		presenterUrl: "https://example.com/presenter",
		purpose: "A useful tool",
		supportedVersions: "2024+",
		targets: [
			{
				label: "Windows",
				url: "https://example.com/win",
				environment: "Windows",
				installNotes: "Unzip",
			},
			{
				label: "Mac",
				url: "https://example.com/mac",
				environment: "macOS",
				installNotes: "Install",
			},
		],
		license: {
			id: "MIT",
			name: "MIT License",
			url: "https://example.com/license",
			appliesToSource: false,
			appliesToBinary: true,
		},
		tags: ["separate, listing tag"],
	};
	const listingMeta: NonNullable<PackageRecord["listingMeta"]> = {
		description: "A preserved description",
		category: "effects",
		tags: ["one, two", "three"],
		platforms: ["premiere, pro", "davinci-resolve"],
		compatibility: { minAppVersion: "24.0", maxAppVersion: "25.0" },
	};
	const published: PackageRecord = {
		...PUBLISHED,
		version: "1.1.0",
		listing,
		listingMeta,
	};
	const adminAuth = () =>
		makeAuth({
			getSession: vi.fn(async () => ({ ...PRINCIPAL, role: "admin" as const })),
		});

	itTimed(
		"preserves all listing values when editing a published package",
		async () => {
			const publisher = makePublisher({
				listPackages: async () => ({
					items: [published],
					total: 1,
					limit: 50,
					offset: 0,
				}),
				updateListing: async () => ({
					...published,
					version: "1.1.1",
					updatedAt: "2026-12-11T00:00:00Z",
				}),
			});
			render(<Dashboard auth={adminAuth()} publisher={publisher} />);
			await screen.findByText(published.title);
			fireEvent.click(screen.getByText("Edit listing details"));
			const element = screen.getByRole("form", {
				name: "Edit external listing",
			}) as HTMLFormElement;
			const form = within(element);
			expect(element.checkValidity()).toBe(true);
			expect((form.getByLabelText("Version") as HTMLInputElement).value).toBe(
				"1.1.1",
			);
			expect(
				(form.getByLabelText("Description") as HTMLTextAreaElement).value,
			).toBe(listingMeta.description);
			expect(
				(form.getByLabelText("Purpose") as HTMLTextAreaElement).value,
			).toBe(listing.purpose);
			expect((form.getByLabelText("Tags") as HTMLInputElement).value).toBe(
				"one, two, three",
			);
			expect((form.getByLabelText("Platforms") as HTMLInputElement).value).toBe(
				"premiere, pro, davinci-resolve",
			);
			expect(form.getByLabelText("Description").id).not.toBe(
				screen
					.getByRole("form", { name: "External listing form" })
					.querySelector('[name="description"]')?.id,
			);
			fireEvent.click(
				form.getByRole("checkbox", {
					name: "I have the right to distribute this content",
				}),
			);
			fireEvent.click(form.getByRole("button", { name: "Save listing" }));
			await waitFor(() =>
				expect(
					publisher.calls.filter((call) => call.method === "updateListing"),
				).toHaveLength(1),
			);
			expect(
				publisher.calls.find((call) => call.method === "updateListing")?.args,
			).toEqual([
				published.packageId,
				{
					contentId: published.contentId,
					version: "1.1.1",
					type: published.type,
					title: published.title,
					...listingMeta,
					listing,
				},
			]);
			await waitFor(() => {
				const refreshed = within(
					screen.getByRole("form", { name: "Edit external listing" }),
				);
				expect(
					(refreshed.getByLabelText("Version") as HTMLInputElement).value,
				).toBe("1.1.2");
				expect(
					(
						refreshed.getByRole("checkbox", {
							name: "I have the right to distribute this content",
						}) as HTMLInputElement
					).checked,
				).toBe(false);
			});
		},
	);

	itTimed("keeps the current version for a draft listing", async () => {
		const draft: PackageRecord = { ...published, status: "draft" };
		const publisher = makePublisher({
			listPackages: async () => ({
				items: [draft],
				total: 1,
				limit: 50,
				offset: 0,
			}),
		});
		render(<Dashboard auth={adminAuth()} publisher={publisher} />);
		await screen.findByText(draft.title);
		fireEvent.click(screen.getByText("Edit listing details"));
		const form = within(
			screen.getByRole("form", { name: "Edit external listing" }),
		);
		expect((form.getByLabelText("Version") as HTMLInputElement).value).toBe(
			"1.1.0",
		);
	});

	itTimed(
		"hides listing publication actions from creators while retaining revocation and ZIP actions",
		async () => {
			const draft: PackageRecord = {
				...published,
				packageId: "listing-draft",
				title: "Draft listing",
				status: "draft",
				listing: { ...listing, relation: "author" },
			};
			const live: PackageRecord = {
				...published,
				packageId: "listing-live",
				title: "Live listing",
				listing: { ...listing, relation: "author" },
			};
			const zip: PackageRecord = {
				...DRAFT,
				packageId: "zip-draft",
				title: "ZIP draft",
			};
			const publisher = makePublisher({
				listPackages: async () => ({
					items: [draft, live, zip],
					total: 3,
					limit: 50,
					offset: 0,
				}),
			});
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			const draftRow = (await screen.findByText("Draft listing")).closest(
				"li",
			) as HTMLLIElement;
			const liveRow = screen
				.getByText("Live listing")
				.closest("li") as HTMLLIElement;
			const zipRow = screen
				.getByText("ZIP draft")
				.closest("li") as HTMLLIElement;
			expect(
				screen.queryByRole("form", { name: "External listing form" }),
			).toBeNull();
			for (const row of [draftRow, liveRow]) {
				expect(within(row).queryByText("Edit listing details")).toBeNull();
				expect(within(row).queryByText("SNS links")).toBeNull();
				expect(
					within(row).queryByRole("button", { name: "Publish" }),
				).toBeNull();
			}
			expect(
				within(liveRow).getByRole("button", { name: "Revoke" }),
			).toBeTruthy();
			expect(
				within(zipRow).getByRole("button", { name: "Publish" }),
			).toBeTruthy();
			expect(within(zipRow).getByText("SNS links")).toBeTruthy();
			expect(
				screen.getByRole("form", { name: "Publish package form" }),
			).toBeTruthy();
		},
	);
});

describe("Dashboard ZIP publish form", () => {
	// The package list also renders a GitHub source form with an identical
	// rights checkbox; scope every query to the publish form.
	const publishForm = () =>
		within(screen.getByRole("form", { name: "Publish package form" }));

	function fillRequiredFields({ agree = true }: { agree?: boolean } = {}) {
		const form = publishForm();
		fireEvent.change(form.getByLabelText("Content ID"), {
			target: { value: "grain-overlay" },
		});
		fireEvent.change(form.getByLabelText("Version"), {
			target: { value: "1.2.0" },
		});
		fireEvent.change(form.getByLabelText("Title"), {
			target: { value: "Grain Overlay" },
		});
		fireEvent.change(form.getByLabelText("Description"), {
			target: { value: "Subtle film-grain overlay generator." },
		});
		fireEvent.change(form.getByLabelText("Platforms"), {
			target: { value: "after-effects" },
		});
		fireEvent.change(form.getByLabelText("License ID"), {
			target: { value: "MIT" },
		});
		if (agree) {
			fireEvent.click(
				form.getByRole("checkbox", {
					name: "I have the right to distribute this content",
				}),
			);
		}
	}

	itTimed("blocks submission without an archive", async () => {
		const publisher = makePublisher();
		render(<Dashboard auth={makeAuth()} publisher={publisher} />);
		await screen.findByText("Grain Overlay");
		fillRequiredFields();
		fireEvent.click(screen.getByRole("button", { name: "Create & upload" }));
		expect(
			await screen.findByText("Choose a .zip archive.", undefined, {
				timeout: 10_000,
			}),
		).toBeTruthy();
		expect(
			publisher.calls.filter((call) => call.method !== "listPackages"),
		).toHaveLength(0);
	});

	itTimed(
		"blocks submission until the rights confirmation is ticked",
		async () => {
			const publisher = makePublisher();
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			await screen.findByText("Grain Overlay");
			fillRequiredFields({ agree: false });

			const zip = new File(
				[new Uint8Array([0x50, 0x4b, 0x03, 0x04])],
				"grain.zip",
				{ type: "application/zip" },
			);
			const fileInput = screen.getByLabelText(
				"Package archive (.zip)",
			) as HTMLInputElement;
			Object.defineProperty(fileInput, "files", {
				value: [zip],
				configurable: true,
			});
			fireEvent.change(fileInput);
			fireEvent.click(screen.getByRole("button", { name: "Create & upload" }));

			expect(
				await screen.findByText(
					"Confirm the distribution rights statement to continue.",
					undefined,
					{ timeout: 10_000 },
				),
			).toBeTruthy();
			expect(
				publisher.calls.filter((call) => call.method !== "listPackages"),
			).toHaveLength(0);
		},
	);

	itTimed("creates, uploads, and publishes a package from a ZIP", async () => {
		const publisher = makePublisher({
			createPackage: vi.fn(async (request: PackageCreateRequest) => ({
				...DRAFT,
				contentId: request.contentId,
			})),
			uploadArchive: vi.fn(async () => DRAFT),
			publishPackage: vi.fn(async () => PUBLISHED),
		});
		render(<Dashboard auth={makeAuth()} publisher={publisher} />);
		await screen.findByText("Grain Overlay");
		fillRequiredFields();

		// A plain payload ZIP is enough: the form injects the manifest
		// generated from these fields before upload (Issue #1062).
		const zipBytes = await buildZip([
			{ name: "preset/grain.jsx", data: "// grain\n" },
		]);
		const zip = new File([new Uint8Array(zipBytes)], "grain.zip", {
			type: "application/zip",
		});
		const fileInput = screen.getByLabelText(
			"Package archive (.zip)",
		) as HTMLInputElement;
		Object.defineProperty(fileInput, "files", {
			value: [zip],
			configurable: true,
		});
		fireEvent.change(fileInput);
		fireEvent.click(
			screen.getByRole("checkbox", {
				name: "Publish immediately after upload",
			}),
		);
		fireEvent.click(screen.getByRole("button", { name: "Create & upload" }));

		await waitFor(
			() => {
				const methods = publisher.calls.map((call) => call.method);
				expect(methods.slice(0, 4)).toEqual([
					"listPackages",
					"createPackage",
					"uploadArchive",
					"publishPackage",
				]);
			},
			{ timeout: 10_000 },
		);
		const createCall = publisher.calls.find(
			(call) => call.method === "createPackage",
		);
		expect(createCall?.args[0]).toMatchObject({
			contentId: "grain-overlay",
			version: "1.2.0",
			type: "script",
			platforms: ["after-effects"],
			license: { id: "MIT" },
		});
		const uploadCall = publisher.calls.find(
			(call) => call.method === "uploadArchive",
		);
		// The uploaded body is the repacked archive (manifest injected),
		// not the picked File itself.
		expect(uploadCall?.args[1]).toBeInstanceOf(Blob);
	});
});

describe("Dashboard package update & cleanup lifecycle", () => {
	const REVOCED_LIST: PackageListResponse = {
		items: [REVOKED],
		total: 1,
		limit: 50,
		offset: 0,
	};

	const updateForm = () =>
		within(screen.getByRole("form", { name: "Package archive update" }));

	async function pickZip(
		form: ReturnType<typeof within>,
		name = "grain-v2.zip",
	): Promise<File> {
		// The update path rewrites the manifest's version inside the ZIP,
		// so the fixture must be a real archive carrying one (Issue #1062).
		const bytes = await packageZip("grain-overlay", "1.2.0");
		const zip = new File([new Uint8Array(bytes)], name, {
			type: "application/zip",
		});
		const input = form.getByLabelText(
			"Replacement archive (.zip)",
		) as HTMLInputElement;
		Object.defineProperty(input, "files", {
			value: [zip],
			configurable: true,
		});
		fireEvent.change(input);
		return zip;
	}

	function tickUpdateConsent(form: ReturnType<typeof within>) {
		fireEvent.click(
			form.getByRole("checkbox", {
				name: "I have the right to distribute this content",
			}),
		);
	}

	itTimed(
		"stages and publishes a replacement ZIP on the same package",
		async () => {
			const updated: PackageRecord = {
				...PUBLISHED,
				version: "1.3.0",
				archiveCleanup: "complete",
			} as PackageRecord;
			const publisher = makePublisher({
				uploadArchive: vi.fn(async () => PUBLISHED),
				publishPackage: vi.fn(async () => updated),
			});
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			await screen.findByText("Grain Overlay");

			const form = updateForm();
			await pickZip(form);
			tickUpdateConsent(form);
			fireEvent.click(
				form.getByRole("button", { name: "Upload & publish update" }),
			);

			await waitFor(
				() => {
					const methods = publisher.calls.map((call) => call.method);
					expect(methods).toEqual([
						"listPackages",
						"uploadArchive",
						"publishPackage",
					]);
				},
				{ timeout: 10_000 },
			);
			const uploadCall = publisher.calls.find(
				(call) => call.method === "uploadArchive",
			);
			expect(uploadCall?.args[0]).toBe("grain-overlay-pack");
			// The uploaded body is the repacked archive (version bumped in
			// the manifest), not the picked File itself.
			expect(uploadCall?.args[1]).toBeInstanceOf(Blob);
			const publishCall = publisher.calls.find(
				(call) => call.method === "publishPackage",
			);
			expect(publishCall?.args[0]).toBe("grain-overlay-pack");
			// No duplicate package is created for an update.
			expect(
				publisher.calls.some((call) => call.method === "createPackage"),
			).toBe(false);
			expect(await screen.findByText("Archive update published.")).toBeTruthy();
		},
	);

	itTimed(
		"updates a published package from a ZIP with no manifest",
		async () => {
			const publishedManifest: TyPlusManifest = {
				manifestVersion: 1,
				contentId: "grain-overlay",
				version: "1.2.0",
				type: "script",
				title: "Grain Overlay",
				description: "Published metadata",
				tags: ["grain"],
				platforms: ["after-effects"],
				license: { id: "MIT" },
				install: { rootPath: "presets" },
			};
			const publisher = makePublisher({
				getArchiveManifest: vi.fn(async () => publishedManifest),
				uploadArchive: vi.fn(async () => PUBLISHED),
				publishPackage: vi.fn(async () => ({
					...PUBLISHED,
					version: "1.3.0",
				})),
			});
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			await screen.findByText("Grain Overlay");

			const form = updateForm();
			const payload = "// replacement script\n";
			const filename = "presets/main.jsx";
			const bytes = await buildZip([{ name: filename, data: payload }]);
			const zip = new File([new Uint8Array(bytes)], "replacement.zip", {
				type: "application/zip",
			});
			const input = form.getByLabelText("Replacement archive (.zip)");
			fireEvent.change(input, { target: { files: [zip] } });
			fireEvent.change(form.getByRole("textbox", { name: "Version" }), {
				target: { value: "1.3.0" },
			});
			tickUpdateConsent(form);
			fireEvent.click(
				form.getByRole("button", { name: "Upload & publish update" }),
			);

			expect(await screen.findByText("Archive update published.")).toBeTruthy();
			expect(publisher.calls.map((call) => call.method)).toEqual([
				"listPackages",
				"getArchiveManifest",
				"uploadArchive",
				"publishPackage",
			]);
			expect(publisher.calls[1]?.args).toEqual([PUBLISHED.packageId]);
			expect(publisher.calls[3]?.args).toEqual([PUBLISHED.packageId]);
			const archive = publisher.calls[2]?.args[1] as Blob;
			const inspection = await inspectZip(
				new Uint8Array(await archive.arrayBuffer()),
			);
			const decoder = new TextDecoder();
			expect(
				JSON.parse(
					decoder.decode(await inspection.readFile("ty-plus.manifest.json")),
				),
			).toEqual({ ...publishedManifest, version: "1.3.0" });
			expect(decoder.decode(await inspection.readFile(filename))).toBe(payload);
		},
	);

	itTimed(
		"keeps the live revision and reports the error when update publish fails",
		async () => {
			const publisher = makePublisher({
				uploadArchive: vi.fn(async () => PUBLISHED),
				publishPackage: vi.fn(async () => {
					throw new ApiError(
						409,
						"conflict",
						"Published version must be greater than the current version.",
					);
				}),
				getPackage: vi.fn(async () => PUBLISHED),
			});
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			await screen.findByText("Grain Overlay");

			const form = updateForm();
			await pickZip(form);
			tickUpdateConsent(form);
			fireEvent.click(
				form.getByRole("button", { name: "Upload & publish update" }),
			);

			expect(
				await screen.findByText(
					/conflicts with an existing package/,
					undefined,
					{
						timeout: 10_000,
					},
				),
			).toBeTruthy();
			// The staged upload may have succeeded; the row refetches the
			// authoritative state instead of implying a publish happened.
			await waitFor(() => {
				expect(
					publisher.calls.some((call) => call.method === "getPackage"),
				).toBe(true);
			});
			// Still published, still the same package — no duplicate created.
			expect(screen.getByText("Published")).toBeTruthy();
			expect(
				publisher.calls.filter((call) => call.method === "createPackage"),
			).toHaveLength(0);
		},
	);

	itTimed(
		"warns on incomplete cleanup after revoke and retries via re-revoke",
		async () => {
			let revokeCalls = 0;
			const publisher = makePublisher({
				revokePackage: vi.fn(async () => {
					revokeCalls += 1;
					return {
						...REVOKED,
						archiveCleanup: revokeCalls === 1 ? "incomplete" : "complete",
					} as PackageRecord;
				}),
			});
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			await screen.findByText("Grain Overlay");

			fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
			fireEvent.click(
				screen.getByRole("checkbox", {
					name: /rights to this content/,
				}),
			);
			fireEvent.click(screen.getByRole("button", { name: "Confirm revoke" }));

			// The revoke committed but deletion was partial: the UI must say
			// so instead of reporting a clean revoke.
			expect(
				await screen.findByText(/could not be deleted yet/, undefined, {
					timeout: 10_000,
				}),
			).toBeTruthy();
			expect(await screen.findByText("Revoked")).toBeTruthy();

			fireEvent.click(
				screen.getByRole("button", { name: "Retry archive cleanup" }),
			);
			expect(
				await screen.findByText("Archive cleanup finished.", undefined, {
					timeout: 10_000,
				}),
			).toBeTruthy();
			await waitFor(() => {
				expect(
					publisher.calls.filter((call) => call.method === "revokePackage"),
				).toHaveLength(2);
			});
		},
	);

	itTimed(
		"keeps cleanup retry available for a revoked package after reload",
		async () => {
			const publisher = makePublisher({
				listPackages: vi.fn(async () => REVOCED_LIST),
				revokePackage: vi.fn(
					async () =>
						({
							...REVOKED,
							archiveCleanup: "incomplete",
						}) as PackageRecord,
				),
			});
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			await screen.findByText("Grain Overlay");

			// No prior in-session action: the revoked row itself exposes the
			// retry, driven entirely by authoritative list state.
			fireEvent.click(
				screen.getByRole("button", { name: "Retry archive cleanup" }),
			);
			await waitFor(() => {
				expect(
					publisher.calls.some(
						(call) =>
							call.method === "revokePackage" &&
							call.args[0] === "grain-overlay-pack",
					),
				).toBe(true);
			});
			expect(
				await screen.findByText(/could not be deleted yet/, undefined, {
					timeout: 10_000,
				}),
			).toBeTruthy();
		},
	);

	itTimed(
		"warns when a draft publish reports incomplete archive cleanup",
		async () => {
			const draftOnly: PackageListResponse = {
				items: [DRAFT],
				total: 1,
				limit: 50,
				offset: 0,
			};
			const publisher = makePublisher({
				listPackages: vi.fn(async () => draftOnly),
				publishPackage: vi.fn(
					async () =>
						({
							...PUBLISHED,
							archiveCleanup: "incomplete",
						}) as PackageRecord,
				),
			});
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			await screen.findByText("Grain Overlay");
			fireEvent.click(screen.getByRole("button", { name: "Publish" }));
			expect(
				await screen.findByText(/could not be deleted yet/, undefined, {
					timeout: 10_000,
				}),
			).toBeTruthy();
		},
	);
});

describe("Dashboard GitHub Release publish", () => {
	const EMPTY_LIST: PackageListResponse = {
		items: [],
		total: 0,
		limit: 50,
		offset: 0,
	};

	const GITHUB_PUBLISHED: PackageRecord = {
		...PUBLISHED,
		source: {
			kind: "github-release",
			repo: "grain-studio/grain-overlay",
			tag: "v1.3.0",
		},
	};

	async function waitForDashboard() {
		// The empty-state copy proves the session + list round-trip settled.
		expect(
			await screen.findByText(
				"No packages yet. Publish your first package below.",
			),
		).toBeTruthy();
	}

	function switchToGitHubSource() {
		fireEvent.click(screen.getByRole("button", { name: "GitHub Release" }));
	}

	// The listing form shares several field labels with the publish form;
	// scope every query to the publish form.
	const publishForm = () =>
		within(screen.getByRole("form", { name: "Publish package form" }));

	function fillPublishMetadata() {
		const form = publishForm();
		fireEvent.change(form.getByLabelText("Content ID"), {
			target: { value: "grain-overlay" },
		});
		fireEvent.change(form.getByLabelText("Version"), {
			target: { value: "1.3.0" },
		});
		fireEvent.change(form.getByLabelText("Title"), {
			target: { value: "Grain Overlay" },
		});
		fireEvent.change(form.getByLabelText("Description"), {
			target: { value: "Subtle film-grain overlay generator." },
		});
		fireEvent.change(form.getByLabelText("Platforms"), {
			target: { value: "after-effects" },
		});
		fireEvent.change(form.getByLabelText("License ID"), {
			target: { value: "MIT" },
		});
	}

	function fillGitHubSource({
		repo = "grain-studio/grain-overlay",
		tag,
		agree = true,
	}: {
		repo?: string;
		tag?: string;
		agree?: boolean;
	} = {}) {
		const form = publishForm();
		fireEvent.change(form.getByLabelText("Repository (owner/name)"), {
			target: { value: repo },
		});
		if (tag !== undefined) {
			fireEvent.change(form.getByLabelText("Release tag (optional)"), {
				target: { value: tag },
			});
		}
		if (agree) {
			fireEvent.click(
				form.getByRole("checkbox", {
					name: "I have the right to distribute this content",
				}),
			);
		}
	}

	itTimed(
		"publishes a first package from a GitHub Release tag without a file",
		async () => {
			const publisher = makePublisher({
				listPackages: vi.fn(async () => EMPTY_LIST),
				createPackage: vi.fn(async (request: PackageCreateRequest) => ({
					...DRAFT,
					contentId: request.contentId,
				})),
				registerGitHubSource: vi.fn(async () => GITHUB_PUBLISHED),
			});
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			await waitForDashboard();

			switchToGitHubSource();
			fillPublishMetadata();
			fillGitHubSource({ tag: "v1.3.0" });
			fireEvent.click(
				screen.getByRole("button", { name: "Publish from GitHub Release" }),
			);

			await waitFor(
				() => {
					const methods = publisher.calls.map((call) => call.method);
					expect(methods).toEqual([
						"listPackages",
						"createPackage",
						"registerGitHubSource",
						"listPackages",
					]);
				},
				{ timeout: 10_000 },
			);
			const sourceCall = publisher.calls.find(
				(call) => call.method === "registerGitHubSource",
			);
			expect(sourceCall?.args[0]).toBe("grain-overlay-pack");
			expect(sourceCall?.args[1]).toEqual({
				repo: "grain-studio/grain-overlay",
				tag: "v1.3.0",
			});
			// No local archive is ever involved on the GitHub path.
			expect(
				publisher.calls.some((call) => call.method === "uploadArchive"),
			).toBe(false);
		},
	);

	itTimed("syncs the latest release when the tag is left empty", async () => {
		const publisher = makePublisher({
			listPackages: vi.fn(async () => EMPTY_LIST),
			registerGitHubSource: vi.fn(async () => GITHUB_PUBLISHED),
		});
		render(<Dashboard auth={makeAuth()} publisher={publisher} />);
		await waitForDashboard();

		switchToGitHubSource();
		fillPublishMetadata();
		fillGitHubSource();
		fireEvent.click(
			screen.getByRole("button", { name: "Publish from GitHub Release" }),
		);

		await waitFor(() => {
			expect(
				publisher.calls.some((call) => call.method === "registerGitHubSource"),
			).toBe(true);
		});
		const sourceCall = publisher.calls.find(
			(call) => call.method === "registerGitHubSource",
		);
		expect(sourceCall?.args[1]).toEqual({
			repo: "grain-studio/grain-overlay",
		});
		expect(sourceCall?.args[1]).not.toHaveProperty("tag");
	});

	itTimed(
		"blocks GitHub publish until the rights confirmation is ticked",
		async () => {
			const publisher = makePublisher({
				listPackages: vi.fn(async () => EMPTY_LIST),
			});
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			await waitForDashboard();

			switchToGitHubSource();
			fillPublishMetadata();
			fillGitHubSource({ tag: "v1.3.0", agree: false });
			fireEvent.click(
				screen.getByRole("button", { name: "Publish from GitHub Release" }),
			);

			expect(
				await screen.findByText(
					"Confirm the distribution rights statement to continue.",
					undefined,
					{ timeout: 10_000 },
				),
			).toBeTruthy();
			expect(
				publisher.calls.filter((call) => call.method !== "listPackages"),
			).toHaveLength(0);
		},
	);

	itTimed(
		"reuses the created draft on retry instead of duplicating it",
		async () => {
			let attempts = 0;
			const publisher = makePublisher({
				listPackages: vi.fn(async () => EMPTY_LIST),
				registerGitHubSource: vi.fn(async () => {
					attempts += 1;
					if (attempts === 1) {
						throw new ApiError(
							404,
							"content_not_found",
							"GitHub release not found.",
						);
					}
					return GITHUB_PUBLISHED;
				}),
			});
			render(<Dashboard auth={makeAuth()} publisher={publisher} />);
			await waitForDashboard();

			switchToGitHubSource();
			fillPublishMetadata();
			fillGitHubSource({ tag: "v1.3.0" });
			const submit = screen.getByRole("button", {
				name: "Publish from GitHub Release",
			});
			fireEvent.click(submit);

			expect(
				await screen.findByText(
					"No GitHub release found for that repository and tag.",
					undefined,
					{ timeout: 10_000 },
				),
			).toBeTruthy();
			// The draft exists server-side; the form says a retry reuses it.
			expect(screen.getByText(/no duplicate draft is created/i)).toBeTruthy();

			fireEvent.click(submit);
			await waitFor(() => {
				expect(
					publisher.calls.filter(
						(call) => call.method === "registerGitHubSource",
					),
				).toHaveLength(2);
			});
			expect(
				publisher.calls.filter((call) => call.method === "createPackage"),
			).toHaveLength(1);
		},
	);
});
