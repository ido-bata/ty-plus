import { createFileRoute } from "@tanstack/react-router";
import { relayPublisher } from "../../../server/publisher";

/**
 * Same-origin relay for the publisher write surface (Issue #1013):
 * `/publisher/v1/*` — package create / ZIP archive upload / publish /
 * revoke / GitHub source sync / reports — forwarded verbatim to the
 * publisher Worker, including binary `application/zip` bodies.
 */
export const Route = createFileRoute("/publisher/v1/$")({
	server: {
		handlers: {
			ANY: async ({ request }) => relayPublisher(request),
		},
	},
});
