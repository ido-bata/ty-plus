/**
 * Token / hash primitives for the auth plane (ADR-0009 contract 3).
 *
 * Session tokens and OAuth state values are high-entropy random strings.
 * Only their SHA-256 hex digests are persisted, so a database leak does not
 * yield usable credentials. Comparisons happen through store lookups keyed
 * by the digest; the raw token never leaves the cookie / redirect flow.
 */

const TOKEN_BYTES = 32;

/** URL-safe base64 (no padding) — safe inside a Cookie header value. */
export function base64UrlEncode(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary)
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/g, "");
}

/** Decode a base64url string (padding optional) into bytes. */
export function base64UrlDecode(value: string): Uint8Array {
	const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
	const padded = base64.padEnd(
		base64.length + ((4 - (base64.length % 4)) % 4),
		"=",
	);
	const binary = atob(padded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

/** Cryptographically random opaque token (256 bits, base64url). */
export function randomToken(): string {
	const bytes = new Uint8Array(TOKEN_BYTES);
	crypto.getRandomValues(bytes);
	return base64UrlEncode(bytes);
}

/** Raw SHA-256 digest bytes. */
export async function sha256Bytes(value: string): Promise<Uint8Array> {
	return new Uint8Array(
		await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
	);
}

/** Lowercase hex SHA-256 digest used as the persistence key. */
export async function sha256Hex(value: string): Promise<string> {
	const digest = await sha256Bytes(value);
	return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Base64url SHA-256 digest — the PKCE S256 `code_challenge` form. */
export async function sha256Base64Url(value: string): Promise<string> {
	return base64UrlEncode(await sha256Bytes(value));
}
