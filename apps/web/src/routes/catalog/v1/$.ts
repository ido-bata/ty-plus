import { createFileRoute } from "@tanstack/react-router";
import { relayPublisher } from "../../../server/publisher";

/**
 * Same-origin relay for the dynamic catalog read face (Issue #1013):
 * `/catalog/v1/*` is forwarded to the publisher Worker, which projects the
 * D1-backed community catalog. Distinct from the `/catalog` pages, which
 * keep using the server-function catalog client.
 */
export const Route = createFileRoute("/catalog/v1/$")({
	server: {
		handlers: {
			ANY: async ({ request }) => relayPublisher(request),
		},
	},
});
