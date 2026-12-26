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
};

// The released Web and Publisher Workers share the Catalog Free account.
// The service binding keeps the public Web origin on relayed requests.
export default defineConfig(({ mode }) => {
	const target = mode === "preview" ? "preview" : "production";
	const publisher = publisherDeployment[target];
	return {
		worker: {
			...baseWorker,
			name: webDeployment[target].worker,
			env:
				mode === "development"
					? { TY_PLUS_PUBLISHER_ORIGIN: bindings.text(publisher.origin) }
					: { PUBLISHER: bindings.worker({ worker: publisher.worker }) },
		},
	};
});
