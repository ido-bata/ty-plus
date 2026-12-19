import type {
	R2BucketLike,
	R2ObjectBodyLike,
} from "@ty-plus/catalog/adapters/asset-store";

/**
 * Test-only in-memory {@link R2BucketLike}. Mirrors the subset of the R2
 * binding contract the catalog asset store uses (`get`/`put`/`delete` with
 * `customMetadata`); never imported by the Worker bundle.
 */
export function createMemoryR2Bucket(): R2BucketLike & {
	readonly objects: Map<
		string,
		{ body: Uint8Array; customMetadata?: Record<string, string> }
	>;
} {
	const objects = new Map<
		string,
		{ body: Uint8Array; customMetadata?: Record<string, string> }
	>();
	return {
		objects,
		async get(key: string): Promise<R2ObjectBodyLike | null> {
			const object = objects.get(key);
			if (!object) {
				return null;
			}
			return {
				arrayBuffer: async () =>
					object.body.buffer.slice(
						object.body.byteOffset,
						object.body.byteOffset + object.body.byteLength,
					) as ArrayBuffer,
				size: object.body.byteLength,
				customMetadata: object.customMetadata,
			};
		},
		async put(
			key: string,
			value: Uint8Array | ReadableStream<Uint8Array> | string,
			options?: { customMetadata?: Record<string, string> },
		): Promise<unknown> {
			let bytes: Uint8Array;
			if (typeof value === "string") {
				bytes = new TextEncoder().encode(value);
			} else if (value instanceof Uint8Array) {
				bytes = value;
			} else {
				bytes = new Uint8Array(await new Response(value).arrayBuffer());
			}
			objects.set(key, {
				body: bytes,
				customMetadata: options?.customMetadata,
			});
			return {};
		},
		async delete(key: string): Promise<void> {
			objects.delete(key);
		},
	};
}
