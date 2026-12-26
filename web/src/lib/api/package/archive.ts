/**
 * Client-side pre-flight checks for package archive uploads
 * (ADR-0009 contract 1). These checks only reject obviously invalid picks
 * early — the server remains the authority on manifest validity, ZIP
 * structure, and the expanded-size / entry-count limits, which cannot be
 * verified without parsing the archive.
 */

/** Contract limit: ZIP compressed size must be ≤ 50 MiB. */
export const MAX_PACKAGE_ZIP_BYTES = 50 * 1024 * 1024;

export type PackageZipRejection =
	| "missing"
	| "wrong_type"
	| "too_large"
	| "empty";

export interface PackageZipCandidate {
	name: string;
	size: number;
	type?: string;
}

const ZIP_EXTENSION = /\.zip$/i;

/**
 * Returns the rejection reason for a picked archive, or `null` when the
 * file passes the client-side pre-checks.
 */
export function validatePackageZip(
	file: PackageZipCandidate | null | undefined,
): PackageZipRejection | null {
	if (!file) return "missing";
	if (!ZIP_EXTENSION.test(file.name)) return "wrong_type";
	if (file.size <= 0) return "empty";
	if (file.size > MAX_PACKAGE_ZIP_BYTES) return "too_large";
	return null;
}

/** Human-readable byte size for hints/errors (e.g. "48.0 MB"). */
export function formatByteSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
