import type {
	AssetObject,
	AssetObjectMeta,
	CatalogAssetStore,
} from "../contract/ports";

/**
 * {@link CatalogAssetStore} over a Cloudflare R2 bucket binding.
 *
 * The bucket interface is declared structurally so the adapter does not
 * depend on `@cloudflare/workers-types`; the real `R2Bucket` satisfies it.
 * Objects are stored under the catalog asset key convention
 * (`assets/<contentId>/r<revision>/<fileName>`) with the declared
 * `sha256`/`sizeBytes` kept in R2 custom metadata for `head()` lookups.
 */
export interface R2BucketLike {
	get(key: string): Promise<R2ObjectBodyLike | null>;
	put(
		key: string,
		value: Uint8Array | ReadableStream<Uint8Array> | string,
		options?: { customMetadata?: Record<string, string> },
	): Promise<unknown>;
	delete(key: string): Promise<void>;
}

export interface R2ObjectBodyLike {
	arrayBuffer(): Promise<ArrayBuffer>;
	size: number;
	customMetadata?: Record<string, string>;
}

export function createR2AssetStore(bucket: R2BucketLike): CatalogAssetStore {
	return {
		async head(key: string): Promise<AssetObjectMeta | null> {
			const object = await bucket.get(key);
			if (!object) {
				return null;
			}
			const sha256 = object.customMetadata?.sha256;
			return {
				key,
				sizeBytes: object.size,
				...(sha256 && /^[0-9a-f]{64}$/.test(sha256) ? { sha256 } : {}),
			};
		},

		async get(key: string): Promise<AssetObject | null> {
			const object = await bucket.get(key);
			if (!object) {
				return null;
			}
			const sha256 = object.customMetadata?.sha256;
			return {
				key,
				sizeBytes: object.size,
				...(sha256 && /^[0-9a-f]{64}$/.test(sha256) ? { sha256 } : {}),
				body: new Uint8Array(await object.arrayBuffer()),
			};
		},

		async put(
			key: string,
			body: Uint8Array | ReadableStream<Uint8Array>,
			meta: { sizeBytes: number; sha256?: string },
		): Promise<AssetObjectMeta> {
			await bucket.put(key, body, {
				customMetadata: {
					sizeBytes: String(meta.sizeBytes),
					...(meta.sha256 ? { sha256: meta.sha256 } : {}),
				},
			});
			return {
				key,
				sizeBytes: meta.sizeBytes,
				...(meta.sha256 ? { sha256: meta.sha256 } : {}),
			};
		},

		async delete(key: string): Promise<void> {
			await bucket.delete(key);
		},
	};
}

/**
 * In-memory {@link CatalogAssetStore} for tests. Not for production: it
 * keeps every byte in the isolate's heap.
 */
export function createMemoryAssetStore(): CatalogAssetStore {
	const objects = new Map<
		string,
		{ body: Uint8Array; sizeBytes: number; sha256?: string }
	>();
	const toMeta = (key: string): AssetObjectMeta | null => {
		const object = objects.get(key);
		if (!object) {
			return null;
		}
		return {
			key,
			sizeBytes: object.sizeBytes,
			...(object.sha256 ? { sha256: object.sha256 } : {}),
		};
	};
	return {
		async head(key) {
			return toMeta(key);
		},
		async get(key): Promise<AssetObject | null> {
			const object = objects.get(key);
			const meta = toMeta(key);
			if (!object || !meta) {
				return null;
			}
			return { ...meta, body: object.body };
		},
		async put(key, body, meta) {
			const bytes =
				body instanceof Uint8Array
					? body
					: new Uint8Array(await new Response(body).arrayBuffer());
			objects.set(key, {
				body: bytes,
				sizeBytes: meta.sizeBytes,
				...(meta.sha256 ? { sha256: meta.sha256 } : {}),
			});
			return {
				key,
				sizeBytes: meta.sizeBytes,
				...(meta.sha256 ? { sha256: meta.sha256 } : {}),
			};
		},
		async delete(key) {
			objects.delete(key);
		},
	};
}
