import type { ListingLookupResponse, PackageRecord } from "@ty-plus/catalog";
import type { TFunction } from "i18next";
import { useRef, useState } from "react";
import { describeApiError } from "../../../lib/api/error-message";
import type { PublisherClient } from "../../../lib/api/publisher";
import type { FieldErrors, ListingFormState } from "./Fields";
import { httpsUrl, splitList } from "./values";

/**
 * Dedupe probe state for the listing form (Issue #1188): asks the
 * publisher whether the canonical URL already backs another listing.
 * In edit mode the package's own match is filtered out — it is the
 * entry being revised, not a conflict. `reset` invalidates any
 * in-flight probe when the source fields change.
 */
export function useListingLookup({
	publisher,
	editing,
	pkg,
	form,
	t,
	onLookupResult,
	onInvalidSource,
}: {
	publisher: PublisherClient;
	editing: boolean;
	pkg?: PackageRecord;
	form: ListingFormState;
	t: TFunction;
	/** Called after a clean server answer (matches already filtered). */
	onLookupResult: (result: ListingLookupResponse) => void;
	/** Called when the probe inputs are incomplete; receives field errors. */
	onInvalidSource: (errors: FieldErrors) => void;
}) {
	const [lookup, setLookup] = useState<ListingLookupResponse | null>(null);
	const [lookupPending, setLookupPending] = useState(false);
	const [lookupError, setLookupError] = useState<string | null>(null);
	const lookupSequence = useRef(0);
	const checkedUrl = useRef<string | null>(null);

	const reset = () => {
		lookupSequence.current += 1;
		setLookup(null);
		setLookupError(null);
		checkedUrl.current = null;
		setLookupPending(false);
	};

	const runLookup = async () => {
		const url = form.canonicalUrl.trim();
		if (
			!httpsUrl(url) ||
			(!editing &&
				(!form.originalAuthor.trim() || splitList(form.platforms).length === 0))
		) {
			onInvalidSource({
				...(httpsUrl(url)
					? {}
					: { canonicalUrl: t("dashboard.listing.errors.httpsUrl") }),
				...(!form.originalAuthor.trim()
					? { originalAuthor: t("dashboard.form.errors.required") }
					: {}),
				...(splitList(form.platforms).length === 0
					? { platforms: t("dashboard.form.errors.required") }
					: {}),
			});
			return;
		}
		const sequence = ++lookupSequence.current;
		setLookupPending(true);
		setLookupError(null);
		setLookup(null);
		try {
			const result = await publisher.lookupListing({ url });
			if (sequence !== lookupSequence.current) return;
			const filtered: ListingLookupResponse = {
				...result,
				matches: editing
					? result.matches.filter((m) => m.packageId !== pkg?.packageId)
					: result.matches,
			};
			setLookup(filtered);
			checkedUrl.current = url;
			onLookupResult(filtered);
		} catch (cause) {
			if (sequence !== lookupSequence.current) return;
			setLookupError(describeApiError(t, cause));
		} finally {
			setLookupPending((pending) =>
				sequence === lookupSequence.current ? false : pending,
			);
		}
	};

	return { lookup, lookupPending, lookupError, checkedUrl, reset, runLookup };
}
