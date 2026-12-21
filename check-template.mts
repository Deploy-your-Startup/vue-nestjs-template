import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

process.env.PATH = `${dirname(process.execPath)}:${process.env.PATH}`;

const destination = mkdtempSync(join(tmpdir(), "vue-nestjs-template-"));

function run(command: string, args: string[], cwd = destination): void {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${command} ${args.join(" ")} failed`);
}

try {
  const render = [
    "--from",
    "copier==9.18.2",
    "copier",
    "copy",
    "--defaults",
    "--vcs-ref",
    "HEAD",
    "--data",
    "project_name=template-check",
    "--data",
    "display_name=Template Check",
    "--data",
    "k8s_namespace=template-check",
    import.meta.dirname,
    destination,
  ];
  run("uvx", render);
  const [project, factory] = JSON.parse(
    execFileSync("uv", [
      "run", "--with", "pyyaml", "python", "-c",
      "import json, sys, yaml; print(json.dumps([yaml.safe_load(open(f)) for f in sys.argv[1:]]))",
      "factory-interface.yaml", "factory.yaml",
    ], { cwd: destination, encoding: "utf8" }),
  );
  assert.equal(project.version, 1);
  assert.equal(factory.version, 1);
  assert.equal(factory.extends, undefined);
  const feature = factory.workflows.feature;
  assert.equal(feature.acceptance, "plan");
  assert.equal(feature.stations.publish.kind, "agent");
  const { setup, checks } = feature.stations.verify;
  assert.deepEqual(setup, ["setup.dependencies", "setup.browser"]);
  assert.deepEqual(checks, ["checks.lint", "checks.test"]);
  for (const id of [...setup, ...checks]) {
    assert.ok(project.actions[id].argv.length > 0);
  }
  assert.equal(project.actions["checks.test"].argv[0], "pg_virtualenv");
  for (const id of feature.stations.specify.inputs) {
    assert.ok(readFileSync(join(destination, project.resources[id].path), "utf8").trim());
  }
  // A second render must preserve the owner's station and command edits.
  const files = ["factory-interface.yaml", "factory.yaml"];
  for (const file of files) appendFileSync(join(destination, file), "# owner edit\n");
  run("uvx", [...render, "--overwrite"]);
  for (const file of files) {
    assert.ok(readFileSync(join(destination, file), "utf8").endsWith("# owner edit\n"));
  }
  run("python3", [join(import.meta.dirname, "tests/deployment_version_check.py"), destination]);
  // GIVEN a rendered deployment, WHEN its locked CLI loads safe-access commands,
  // THEN the credential-protection runtime is present independently of global startup.
  for (const command of ["inspect", "rotate-client-ca"]) {
    run("uv", ["run", "--locked", "--project", join(destination, "deployment"), "startup", "cluster", command, "--help"]);
  }
  const manifest = JSON.parse(
    readFileSync(join(destination, "package.json"), "utf8"),
  ) as { name: string };
  assert.equal(manifest.name, "template-check");
  assert.match(
    readFileSync(join(destination, "frontend/index.html"), "utf8"),
    /<title>Template Check \| Task board<\/title>/,
  );
  assert.match(
    readFileSync(join(destination, "frontend/src/App.vue"), "utf8"),
    /Template Check/,
  );
  assert.match(readFileSync(join(destination, "deployment/group_vars/all.yml"), "utf8"), /k8s_namespace: "template-check"/);
  // Rendered GitHub expressions must survive Copier and isolate PR cancellation.
  const workflow = readFileSync(join(destination, ".github/workflows/build-and-deploy-backend.yml"), "utf8");
  assert.ok(workflow.includes("github.event.pull_request.number || github.run_id"));
  assert.ok(workflow.includes("cancel-in-progress: ${{ github.event_name == 'pull_request' }}"));
  // The shared build lives under another owner, so the caller grants what it nests.
  assert.ok(workflow.includes("      id-token: write\n"));
  // The verifier runs after the Hub commits immutable station results and plans.
  mkdirSync(join(destination, ".factory/run/stage"), { recursive: true });
  appendFileSync(join(destination, ".factory/run/stage/result.json"), '{"status":"pass"}');
  mkdirSync(join(destination, "openspec/changes/factory-run"), { recursive: true });
  appendFileSync(join(destination, "openspec/changes/factory-run/tasks.md"), "- [ ] Example");
  run("npm", ["ci"]);
  run("npm", ["run", "lint"]);
  if (!process.argv.includes("--lint-only")) {
    run("npx", ["playwright", "install", "chromium"]);
    run("npm", ["test"]);
  }
  console.log(
    "Template generation, lint, HTTP integration, restart persistence and browser E2E passed.",
  );
} finally {
  rmSync(destination, { recursive: true, force: true });
}
