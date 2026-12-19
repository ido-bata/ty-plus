import { createFileRoute } from "@tanstack/react-router";
import { relayPublisher } from "../../server/publisher";

/**
 * Same-origin relay for dynamic catalog asset bytes (Issue #1013):
 * `/assets/{contentId}/r{revision}/{fileName}` — the download descriptors
 * returned by `/catalog/v1` carry URLs on the request origin, so the web
 * origin must serve the bytes too. Forwarded verbatim (binary passthrough).
 */
export const Route = createFileRoute("/assets/$")({
	server: {
		handlers: {
			ANY: async ({ request }) => relayPublisher(request),
		},
	},
});
