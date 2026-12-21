import { createFileRoute } from "@tanstack/react-router";
import { relayPublisher } from "../../server/publisher";

/**
 * Bare `/catalog/v1` has no page route; without this handler it would fall
 * through to `/catalog/$contentId` and render an HTML detail page for
 * `contentId="v1"`. Relay it so the publisher's contract 404 envelope is
 * what the caller sees (Issue #1013).
 */
export const Route = createFileRoute("/catalog/v1")({
	server: {
		handlers: {
			ANY: async ({ request }) => relayPublisher(request),
		},
	},
});
