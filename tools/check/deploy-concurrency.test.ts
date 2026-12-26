import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const WORKFLOW = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../../.github/workflows/web-deploy.yml",
);

interface Workflow {
	concurrency?: { group?: string; "cancel-in-progress"?: unknown };
	jobs?: Record<
		string,
		{
			if?: string;
			concurrency?: { group?: string; "cancel-in-progress"?: unknown };
		}
	>;
}

const doc = parse(readFileSync(WORKFLOW, "utf8")) as Workflow;

// Contract under test (#1052, owner-approved proposal A): deploy runs must
// serialize per target and never cancel an in-progress deploy, while the
// workflow-level group keeps cancelling stale pull_request builds.
//
// GitHub semantics relied on (docs.github.com "Control the concurrency of
// workflows and jobs"): job-level `concurrency` allows at most one running
// job per group; `cancel-in-progress: false` means the running job is never
// cancelled. With the default `queue: single`, at most one job may be
// pending: if A is running, B pending, and C arrives, C replaces B as the
// pending run — pending replacement is expected behaviour, not a defect.
describe("web-deploy.yml deploy concurrency contract", () => {
	it("keeps the workflow-level group cancelling stale PR runs", () => {
		expect(doc.concurrency?.["cancel-in-progress"]).toBe(true);
		expect(doc.concurrency?.group).toContain("github.event_name");
		// workflow_dispatch runs get a unique group so dispatches never
		// cancel each other at workflow level.
		expect(doc.concurrency?.group).toContain("github.run_id");
	});

	it("gates the deploy job to main-branch dispatches only", () => {
		const deploy = doc.jobs?.deploy;
		expect(deploy?.if).toContain("workflow_dispatch");
		expect(deploy?.if).toContain("refs/heads/main");
	});

	it("serializes deploys per target without cancelling in-progress runs", () => {
		const deploy = doc.jobs?.deploy;
		expect(deploy?.concurrency?.group).toBe(
			"web-cf-deploy-${{ inputs.target }}",
		);
		expect(deploy?.concurrency?.["cancel-in-progress"]).toBe(false);
	});

	it("does not put the build job in a deploy concurrency group", () => {
		// Build is read-only (dry-run only, no CF credentials); serializing
		// it would only slow PR/push validation.
		expect(doc.jobs?.build?.concurrency).toBeUndefined();
	});
});
