import { bindings, defineConfig } from "cf/config";
import publisherDeployment from "../services/publisher/deployment.json" with {
	type: "json",
};
import webDeployment from "./deployment.json" with { type: "json" };

// Keep the production Worker identity stable. cf modes are full Worker
// configurations: "preview" must never accidentally replace production.
const baseWorker = {
	entrypoint: "@tanstack/react-start/server-entry",
	compatibilityDate: "2026-11-17",
	compatibilityFlags: ["nodejs_compat"],
	workersDev: true,
	// Match the extensionless canonical paths for prerendered HTML.
	assets: { htmlHandling: "drop-trailing-slash" as const },
};

// Only preview shares an account with Publisher.
export default defineConfig(({ mode }) => {
	const target = mode === "preview" ? "preview" : "production";
	const publisher = publisherDeployment[target];
	return {
		worker: {
			...baseWorker,
			name: webDeployment[target].worker,
			env:
				mode !== "preview"
					? { TY_PLUS_PUBLISHER_ORIGIN: bindings.text(publisher.origin) }
					: { PUBLISHER: bindings.worker({ worker: publisher.worker }) },
		},
	};
});
