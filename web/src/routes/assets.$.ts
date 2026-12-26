import { createFileRoute } from "@tanstack/react-router";
import { relayPublisher } from "../server/publisher";

/**
 * Same-origin relay for dynamic catalog asset bytes (Issue #1013):
 * `/assets/{contentId}/r{revision}/{fileName}` keeps browser downloads on
 * the site origin even when descriptors refer to the publisher Worker.
 * Asset bytes are forwarded verbatim.
 */
export const Route = createFileRoute("/assets/$")({
	server: {
		handlers: {
			ANY: async ({ request }) => relayPublisher(request),
		},
	},
});
