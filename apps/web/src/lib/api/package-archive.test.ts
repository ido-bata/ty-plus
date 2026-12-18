import { describe, expect, it } from "vitest";
import {
	formatByteSize,
	MAX_PACKAGE_ZIP_BYTES,
	validatePackageZip,
} from "./package-archive";

describe("validatePackageZip", () => {
	it("accepts a normal .zip file", () => {
		expect(
			validatePackageZip({
				name: "pack.zip",
				size: 1024,
				type: "application/zip",
			}),
		).toBeNull();
	});

	it("accepts uppercase .ZIP extension", () => {
		expect(validatePackageZip({ name: "PACK.ZIP", size: 10 })).toBeNull();
	});

	it("rejects a missing file", () => {
		expect(validatePackageZip(null)).toBe("missing");
		expect(validatePackageZip(undefined)).toBe("missing");
	});

	it("rejects non-zip extensions", () => {
		expect(validatePackageZip({ name: "pack.tar.gz", size: 10 })).toBe(
			"wrong_type",
		);
		expect(validatePackageZip({ name: "pack", size: 10 })).toBe("wrong_type");
	});

	it("rejects empty files", () => {
		expect(validatePackageZip({ name: "pack.zip", size: 0 })).toBe("empty");
	});

	it("rejects archives over the 50 MiB contract limit", () => {
		expect(
			validatePackageZip({
				name: "pack.zip",
				size: MAX_PACKAGE_ZIP_BYTES + 1,
			}),
		).toBe("too_large");
		expect(
			validatePackageZip({ name: "pack.zip", size: MAX_PACKAGE_ZIP_BYTES }),
		).toBeNull();
	});
});

describe("formatByteSize", () => {
	it("formats bytes, KB, and MB", () => {
		expect(formatByteSize(512)).toBe("512 B");
		expect(formatByteSize(2048)).toBe("2.0 KB");
		expect(formatByteSize(5 * 1024 * 1024)).toBe("5.0 MB");
	});
});
