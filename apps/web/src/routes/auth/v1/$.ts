import { createFileRoute } from "@tanstack/react-router";
import { relayPublisher } from "../../../server/publisher";

/**
 * Same-origin relay for the publisher auth plane (Issue #1013):
 * `/auth/v1/*` on the web origin is forwarded verbatim to the publisher
 * Worker so session cookies, OAuth redirects, status codes and the error
 * envelope stay on one origin.
 */
export const Route = createFileRoute("/auth/v1/$")({
	server: {
		handlers: {
			ANY: async ({ request }) => relayPublisher(request),
		},
	},
});
