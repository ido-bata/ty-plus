// @vitest-environment happy-dom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../../i18n";
import type { CatalogDownloadDescriptor } from "../../../lib/catalog/types";
import { EntryDownload } from "./EntryDownload";

afterEach(cleanup);

const CONTENT = new TextEncoder().encode("print('work area')\n");
const SIZE = CONTENT.byteLength;

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", buffer);
	return [...new Uint8Array(digest)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

async function descriptor(
	overrides: Partial<CatalogDownloadDescriptor> = {},
): Promise<CatalogDownloadDescriptor> {
	return {
		url: "https://catalog.example.test/assets/work-area/r1/fit-selection.jsx",
		sha256: await sha256Hex(CONTENT.buffer as ArrayBuffer),
		sizeBytes: SIZE,
		fileName: "fit-selection.jsx",
		revision: 1,
		...overrides,
	};
}

function stubFetch(
	impl: (input: RequestInfo | URL) => Promise<Response>,
): ReturnType<typeof vi.fn> {
	const fn = vi.fn(impl);
	vi.stubGlobal("fetch", fn);
	return fn;
}

function okResponse(body: ArrayBuffer = CONTENT.buffer as ArrayBuffer) {
	return Promise.resolve(
		new Response(body, {
			status: 200,
			headers: { "content-type": "text/plain" },
		}),
	);
}

beforeEach(() => {
	// happy-dom does not implement object URLs; install spies on the real
	// URL class so `new URL(...)` inside the component keeps working.
	URL.createObjectURL = vi.fn(() => "blob:mock-object-url");
	URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	// @ts-expect-error -- test-only removal of the stubbed statics
	delete URL.createObjectURL;
	// @ts-expect-error -- test-only removal of the stubbed statics
	delete URL.revokeObjectURL;
});

describe("EntryDownload", () => {
	it("fetches the asset, verifies checksum and size, then hands it to the browser", async () => {
		const fetchMock = stubFetch(() => okResponse());
		const click = vi
			.spyOn(HTMLAnchorElement.prototype, "click")
			.mockImplementation(() => {});
		render(<EntryDownload download={await descriptor()} />);

		fireEvent.click(
			screen.getByRole("button", { name: /Download fit-selection\.jsx/ }),
		);

		await waitFor(() =>
			expect(screen.getByRole("status").textContent).toContain(
				"Download requested",
			),
		);
		const status = screen.getByRole("status");
		expect(status.querySelector("strong")?.textContent).toBe(
			"Download requested",
		);
		expect(status.querySelector("span")?.textContent).toBe(
			"Check your browser's download list if it doesn't start.",
		);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		// The request stays on the same-origin relay path.
		expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
			"/assets/work-area/r1/fit-selection.jsx",
		);
		expect(click).toHaveBeenCalledTimes(1);
		expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
	});

	it("refuses to save bytes whose sha256 does not match the descriptor", async () => {
		// Same length as CONTENT — a size mismatch would be rejected before
		// the checksum ever runs, so the tamper must keep the byte count.
		const tampered = new Uint8Array(CONTENT);
		tampered[0] = tampered[0] ^ 0xff;
		stubFetch(() => okResponse(tampered.buffer as ArrayBuffer));
		const click = vi
			.spyOn(HTMLAnchorElement.prototype, "click")
			.mockImplementation(() => {});
		render(<EntryDownload download={await descriptor()} />);

		fireEvent.click(screen.getByRole("button", { name: /Download/ }));

		await waitFor(() =>
			expect(screen.getByRole("alert").textContent).toContain(
				"didn't match its published checksum",
			),
		);
		expect(click).not.toHaveBeenCalled();
		expect(URL.createObjectURL).not.toHaveBeenCalled();
		// Single action contract: Download is gone, only Retry remains.
		expect(
			screen.queryByRole("button", { name: /Download fit-selection/ }),
		).toBeNull();
		expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(1);
	});

	it("refuses to save bytes whose size does not match the descriptor", async () => {
		stubFetch(() => okResponse());
		const click = vi
			.spyOn(HTMLAnchorElement.prototype, "click")
			.mockImplementation(() => {});
		render(
			<EntryDownload download={await descriptor({ sizeBytes: SIZE + 1 })} />,
		);

		fireEvent.click(screen.getByRole("button", { name: /Download/ }));

		await waitFor(() =>
			expect(screen.getByRole("alert").textContent).toContain(
				"didn't match its published checksum",
			),
		);
		expect(click).not.toHaveBeenCalled();
		expect(URL.createObjectURL).not.toHaveBeenCalled();
	});

	it("shows one Retry after a transport failure and recovers on click", async () => {
		let calls = 0;
		stubFetch(() => {
			calls += 1;
			return calls === 1 ? Promise.reject(new Error("offline")) : okResponse();
		});
		const click = vi
			.spyOn(HTMLAnchorElement.prototype, "click")
			.mockImplementation(() => {});
		render(<EntryDownload download={await descriptor()} />);

		fireEvent.click(screen.getByRole("button", { name: /Download/ }));

		await waitFor(() =>
			expect(screen.getByRole("alert").textContent).toContain(
				"Download failed",
			),
		);
		const retries = screen.getAllByRole("button", { name: "Retry" });
		expect(retries).toHaveLength(1);
		const alert = screen.getByRole("alert");
		expect(alert.querySelector("strong")?.textContent).toBe("Download failed");
		expect(within(alert).getByRole("button", { name: "Retry" })).toBe(
			retries[0],
		);
		expect(click).not.toHaveBeenCalled();
		expect(URL.createObjectURL).not.toHaveBeenCalled();

		fireEvent.click(retries[0] as HTMLElement);
		await waitFor(() =>
			expect(screen.getByRole("status").textContent).toContain(
				"Download requested",
			),
		);
		expect(calls).toBe(2);
	});

	it("renders feedback in the target and retries the same download", async () => {
		let calls = 0;
		stubFetch(() => {
			calls += 1;
			return calls === 1 ? Promise.reject(new Error("offline")) : okResponse();
		});
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		const feedbackTarget = document.createElement("div");
		document.body.append(feedbackTarget);
		try {
			const { container } = render(
				<EntryDownload
					download={await descriptor()}
					feedbackTarget={feedbackTarget}
				/>,
			);
			fireEvent.click(screen.getByRole("button", { name: /Download/ }));
			await waitFor(() =>
				expect(within(feedbackTarget).getByRole("alert").textContent).toContain(
					"Download failed",
				),
			);
			expect(within(container).queryByRole("alert")).toBeNull();
			expect(container.childElementCount).toBe(0);
			expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(1);
			fireEvent.click(
				within(feedbackTarget).getByRole("button", { name: "Retry" }),
			);
			await waitFor(() =>
				expect(
					within(feedbackTarget).getByRole("status").textContent,
				).toContain("Download requested"),
			);
			expect(calls).toBe(2);
		} finally {
			feedbackTarget.remove();
		}
	});

	it("treats a non-OK response as a failure, not a partial download", async () => {
		stubFetch(() => Promise.resolve(new Response("nope", { status: 503 })));
		render(<EntryDownload download={await descriptor()} />);

		fireEvent.click(screen.getByRole("button", { name: /Download/ }));

		await waitFor(() =>
			expect(screen.getByRole("alert").textContent).toContain(
				"Download failed",
			),
		);
	});

	it("delivers the file but says verification could not run without crypto.subtle", async () => {
		stubFetch(() => okResponse());
		const click = vi
			.spyOn(HTMLAnchorElement.prototype, "click")
			.mockImplementation(() => {});
		const d = await descriptor();
		const subtle = crypto.subtle;
		vi.stubGlobal("crypto", { subtle: undefined });
		render(<EntryDownload download={d} />);

		fireEvent.click(screen.getByRole("button", { name: /Download/ }));

		await waitFor(() =>
			expect(screen.getByRole("status").textContent).toContain(
				"could not verify the checksum",
			),
		);
		const status = screen.getByRole("status");
		expect(status.querySelector("strong")?.textContent).toBe(
			"Download requested",
		);
		expect(status.querySelector("span")?.textContent).toBe(
			"This browser could not verify the checksum. If a file is saved, compare it with the published SHA-256.",
		);
		expect(click).toHaveBeenCalledTimes(1);
		vi.stubGlobal("crypto", { subtle });
	});
});
