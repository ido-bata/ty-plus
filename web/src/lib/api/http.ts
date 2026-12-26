/**
 * Minimal same-origin JSON client for the `/auth/v1` and `/publisher/v1`
 * contracts (ADR-0009). The wire contract is defined by
 * `docs/architecture/catalog/schemas/*.json` and `fixtures/`; clients depend
 * only on the HTTP status and `error.code` of the error envelope.
 */

export type ApiFetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Contract error envelope code, or a client-side transport code. */
export type ApiErrorCode = string;

export const NETWORK_UNAVAILABLE = "network_unavailable";

export class ApiError extends Error {
	readonly status: number;
	readonly code: ApiErrorCode;

	constructor(status: number, code: ApiErrorCode, message: string) {
		super(message);
		this.name = "ApiError";
		this.status = status;
		this.code = code;
	}
}

export function isApiError(error: unknown): error is ApiError {
	return error instanceof ApiError;
}

const defaultFetch: ApiFetch = (input, init) => fetch(input, init);

interface ApiRequestOptions {
	method?: "GET" | "POST" | "PUT" | "DELETE";
	/** JSON-serializable body. Mutually exclusive with `rawBody`. */
	body?: unknown;
	/**
	 * Pre-serialized body sent verbatim (e.g. `application/zip` archive
	 * bytes). `contentType` must be provided with it.
	 */
	rawBody?: BodyInit;
	contentType?: string;
	fetchImpl?: ApiFetch;
}

function errorCodeFromBody(body: unknown, status: number): ApiErrorCode {
	if (
		typeof body === "object" &&
		body !== null &&
		"error" in body &&
		typeof (body as { error?: unknown }).error === "object" &&
		(body as { error?: { code?: unknown } }).error !== null
	) {
		const code = (body as { error: { code?: unknown } }).error.code;
		if (typeof code === "string" && code.length > 0) return code;
	}
	// Non-envelope failures still surface through the HTTP status; keep a
	// stable client-side code so UI branches never depend on prose.
	return status === 0 ? NETWORK_UNAVAILABLE : `http_${status}`;
}

function errorMessageFromBody(body: unknown, status: number): string {
	if (
		typeof body === "object" &&
		body !== null &&
		"error" in body &&
		typeof (body as { error?: unknown }).error === "object" &&
		(body as { error?: { message?: unknown } }).error !== null
	) {
		const message = (body as { error: { message?: unknown } }).error.message;
		if (typeof message === "string" && message.length > 0) return message;
	}
	return `Request failed with status ${status}.`;
}

/**
 * Issue a same-origin request and decode the response.
 *
 * - `2xx` returns the parsed JSON body (`undefined` for 204 / empty bodies).
 * - Error responses are parsed for the `{ "error": { code, message } }`
 *   envelope and re-thrown as `ApiError` carrying `status` + `code`.
 * - Transport failures (DNS, offline, CORS) surface as
 *   `ApiError(0, "network_unavailable")` so callers can fail soft.
 */
export async function apiRequest<T>(
	path: string,
	options: ApiRequestOptions = {},
): Promise<T> {
	const {
		method = "GET",
		body,
		rawBody,
		contentType,
		fetchImpl = defaultFetch,
	} = options;

	const headers: Record<string, string> = {
		Accept: "application/json",
	};
	let payload: BodyInit | undefined;
	if (rawBody !== undefined) {
		payload = rawBody;
		headers["Content-Type"] = contentType ?? "application/octet-stream";
	} else if (body !== undefined) {
		payload = JSON.stringify(body);
		headers["Content-Type"] = "application/json";
	}

	let response: Response;
	try {
		response = await fetchImpl(path, {
			method,
			headers,
			body: payload,
			credentials: "same-origin",
		});
	} catch (cause) {
		throw new ApiError(
			0,
			NETWORK_UNAVAILABLE,
			cause instanceof Error ? cause.message : "Network request failed.",
		);
	}

	if (response.status === 204) return undefined as T;

	const text = await response.text();
	let parsed: unknown;
	if (text.length > 0) {
		try {
			parsed = JSON.parse(text);
		} catch {
			parsed = undefined;
		}
	}

	if (!response.ok) {
		throw new ApiError(
			response.status,
			errorCodeFromBody(parsed, response.status),
			errorMessageFromBody(parsed, response.status),
		);
	}

	return parsed as T;
}
