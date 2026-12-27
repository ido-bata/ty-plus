// Isolated process fixture. Only the test harness supplies this executable.
const [mode, action, nonce] = process.argv.slice(2);
if (
	mode !== "--native-release" ||
	!((action === "trial" && nonce) || (action === "describe" && !nonce))
) {
	process.exit(13);
}
const fault = process.env.TRIAL_FIXTURE_FAULT;
if (fault === "no-response") process.exit(0);
const reply = {
	...(action === "trial"
		? { trial: nonce, worker: process.env.TY_PLUS_WORKER_ARTIFACT_SHA256 }
		: {}),
	platform: process.env.TRIAL_FIXTURE_PLATFORM,
	architecture: process.env.TRIAL_FIXTURE_ARCH,
	productVersion: "0.16.0",
	protocolVersion: JSON.parse(process.env.TRIAL_FIXTURE_PROTOCOL ?? "null"),
	actions: ["feed", "archive"],
};
if (fault && Object.hasOwn(reply, fault)) {
	Object.assign(reply, { [fault]: "another generation" });
}
process.stdout.write(JSON.stringify(reply));
if (fault === "exit") process.exitCode = 9;
