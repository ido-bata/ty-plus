// @vitest-environment happy-dom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import type {
	CreatorPrincipal,
	PackageCreateRequest,
	PackageListResponse,
	PackageRecord,
} from "@ty-plus/catalog";
import { afterEach, describe, expect, it, vi } from "vitest";
import sessionFixture from "../../../../../docs/architecture/catalog/fixtures/auth/v1/session.principal.json";
import packageDraftFixture from "../../../../../docs/architecture/catalog/fixtures/publisher/v1/package.draft.json";
import packagePublishedFixture from "../../../../../docs/architecture/catalog/fixtures/publisher/v1/package.published.json";
import packageRevokedFixture from "../../../../../docs/architecture/catalog/fixtures/publisher/v1/package.revoked.json";
import packageListFixture from "../../../../../docs/architecture/catalog/fixtures/publisher/v1/package-list.response.json";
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
	};
}

describe("Dashboard auth guard", () => {
	itTimed("shows the GitHub sign-in prompt when unauthenticated", async () => {
		const auth = makeAuth({
			getSession: vi.fn(async () => null),
		});
		render(<Dashboard auth={auth} publisher={makePublisher()} />);
		const link = await screen.findByRole("link", {
			name: "Sign in with GitHub",
		});
		expect(link.getAttribute("href")).toBe(
			"/auth/v1/github/start?returnTo=%2Fdashboard",
		);
	});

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

	itTimed("registers a GitHub release source for a package", async () => {
		const publisher = makePublisher();
		render(<Dashboard auth={makeAuth()} publisher={publisher} />);
		await screen.findByText("Grain Overlay");

		fireEvent.change(screen.getByLabelText("Repository (owner/name)"), {
			target: { value: "grain-studio/grain-overlay" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Save source" }));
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

describe("Dashboard ZIP publish form", () => {
	function fillRequiredFields({ agree = true }: { agree?: boolean } = {}) {
		fireEvent.change(screen.getByLabelText("Content ID"), {
			target: { value: "grain-overlay" },
		});
		fireEvent.change(screen.getByLabelText("Version"), {
			target: { value: "1.2.0" },
		});
		fireEvent.change(screen.getByLabelText("Title"), {
			target: { value: "Grain Overlay" },
		});
		fireEvent.change(screen.getByLabelText("Description"), {
			target: { value: "Subtle film-grain overlay generator." },
		});
		fireEvent.change(screen.getByLabelText("Platforms"), {
			target: { value: "after-effects" },
		});
		fireEvent.change(screen.getByLabelText("License ID"), {
			target: { value: "MIT" },
		});
		if (agree) {
			fireEvent.click(
				screen.getByRole("checkbox", {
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

		const zip = new File(
			[new Uint8Array([0x50, 0x4b, 0x03, 0x04])],
			"grain.zip",
			{
				type: "application/zip",
			},
		);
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
			type: "plugin",
			platforms: ["after-effects"],
			license: { id: "MIT" },
		});
		const uploadCall = publisher.calls.find(
			(call) => call.method === "uploadArchive",
		);
		expect(uploadCall?.args[1]).toBe(zip);
	});
});
