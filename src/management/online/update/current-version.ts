/**
 * The running panel version, injected at build time by Vite
 * (`TY_PLUS_APP_VERSION` in vite.config.ts, sourced from package.json).
 *
 * Declared here so the update feed client and the settings UI share one
 * version source instead of importing package.json into the bundle.
 */
declare const TY_PLUS_APP_VERSION: string;

const currentVersion =
	typeof TY_PLUS_APP_VERSION === "string" ? TY_PLUS_APP_VERSION : "0.0.0";

/**
 * A prerelease can share the numeric CEP manifest version with other
 * prereleases. The release identity must therefore be injected separately.
 */
declare const TY_PLUS_RELEASE_VERSION: string;
declare const TY_PLUS_RELEASE_CHANNEL: string;

import { isReleaseChannel, type ReleaseChannel } from "./channel";

export const currentReleaseVersion =
	typeof TY_PLUS_RELEASE_VERSION === "string"
		? TY_PLUS_RELEASE_VERSION
		: currentVersion;

export const buildReleaseChannel: ReleaseChannel =
	typeof TY_PLUS_RELEASE_CHANNEL === "string" &&
	isReleaseChannel(TY_PLUS_RELEASE_CHANNEL)
		? TY_PLUS_RELEASE_CHANNEL
		: "stable";
