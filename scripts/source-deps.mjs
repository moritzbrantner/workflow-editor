import { spawnSync } from "node:child_process";
import { access, lstat, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const dependency = {
  packageName: "@moritzbrantner/graph-editor",
  smokeSpecifier: "@moritzbrantner/graph-editor/core",
  sourceEnv: "GRAPH_EDITOR_SOURCE",
  upstreamSourceEnv: "EDITOR_CORE_SOURCE",
  defaultSourceDir: path.resolve(rootDir, "../graph-editor"),
  acceptedSourceNames: ["@moritzbrantner/graph-editor"],
};

const command = process.argv[2] ?? "status";
const sourceDir = path.resolve(process.env[dependency.sourceEnv] ?? dependency.defaultSourceDir);
const targetDir = path.join(rootDir, "node_modules", ...dependency.packageName.split("/"));
const stateDir = path.join(rootDir, "node_modules", ".editor-source-deps");
const stateFile = path.join(stateDir, `${dependency.packageName.replaceAll("/", "__")}.json`);

if (command === "prepare") {
  await prepare();
} else if (command === "restore") {
  await restore();
} else if (command === "status") {
  await status();
} else if (command === "smoke") {
  await smoke();
} else {
  fail(`unknown command ${JSON.stringify(command)}; use prepare, restore, status, or smoke`);
}

async function prepare() {
  const sourceManifest = await readSourceManifest();
  run("bun", ["install", "--frozen-lockfile"], rootDir);
  run("bun", ["install", "--frozen-lockfile"], sourceDir);

  if (process.env[dependency.upstreamSourceEnv] && sourceManifest.scripts?.["source:prepare"]) {
    run("bun", ["run", "source:prepare"], sourceDir);
  }
  if (!sourceManifest.scripts?.build) {
    fail(`${dependency.packageName} source checkout has no build script: ${sourceDir}`);
  }
  run("bun", ["run", "build"], sourceDir);
  await linkSourcePackage();

  const revision = run("git", ["rev-parse", "HEAD"], sourceDir, true).trim();
  await mkdir(stateDir, { recursive: true });
  await writeFile(
    stateFile,
    `${JSON.stringify(
      {
        packageName: dependency.packageName,
        sourcePackageName: sourceManifest.name,
        sourceDir,
        revision,
      },
      null,
      2,
    )}\n`,
  );

  process.stdout.write(
    `source dependency ready: ${dependency.packageName} -> ${sourceDir} @ ${revision.slice(0, 12)}\n`,
  );
}

async function linkSourcePackage() {
  const sourceDistDir = path.join(sourceDir, "dist");
  try {
    await access(sourceDistDir);
  } catch {
    fail(`${dependency.packageName} source build did not create ${sourceDistDir}`);
  }

  await rm(targetDir, { force: true, recursive: true });
  await mkdir(path.dirname(targetDir), { recursive: true });
  await symlink(sourceDir, targetDir, process.platform === "win32" ? "junction" : "dir");
}

async function restore() {
  await rm(targetDir, { force: true, recursive: true });
  await rm(stateFile, { force: true });
  run("bun", ["install", "--frozen-lockfile", "--force"], rootDir);
  process.stdout.write(`pinned dist dependency restored: ${dependency.packageName}\n`);
}

async function status() {
  const state = await readState();
  if (state) {
    const suffix = state.revision ? ` @ ${state.revision.slice(0, 12)}` : "";
    process.stdout.write(
      `source dependency active: ${dependency.packageName} -> ${state.sourceDir}${suffix}\n`,
    );
    return;
  }

  try {
    const targetStat = await lstat(targetDir);
    await access(path.join(targetDir, "package.json"));
    // bun's isolated linker installs every package as a link into node_modules/.bun.
    const bunStoreDir = path.join(rootDir, "node_modules", ".bun") + path.sep;
    if (targetStat.isSymbolicLink() && !(await realpath(targetDir)).startsWith(bunStoreDir)) {
      fail(
        `untracked source link is active for ${dependency.packageName}; rerun source:prepare or source:restore`,
      );
    }
  } catch (error) {
    if (error?.code === "ENOENT") {
      fail(
        `dependency is missing: ${dependency.packageName}; run bun install or source:prepare before checking status`,
      );
    }
    throw error;
  }

  process.stdout.write(`pinned dist dependency active: ${dependency.packageName}\n`);
}

async function smoke() {
  const state = await readState();
  if (!state) {
    fail(`source mode is not active for ${dependency.packageName}`);
  }

  const manifest = JSON.parse(await readFile(path.join(targetDir, "package.json"), "utf8"));
  if (manifest.name !== dependency.packageName) {
    fail(
      `source package has name ${manifest.name ?? "unknown"}, expected ${dependency.packageName}`,
    );
  }

  await import(dependency.smokeSpecifier);
  process.stdout.write(
    `source dependency smoke passed: ${dependency.packageName} @ ${state.revision.slice(0, 12)}\n`,
  );
}

async function readState() {
  try {
    const state = JSON.parse(await readFile(stateFile, "utf8"));
    await access(path.join(targetDir, "package.json"));
    await access(path.join(targetDir, "dist"));
    return state;
  } catch {
    return undefined;
  }
}

async function readSourceManifest() {
  try {
    await access(path.join(sourceDir, "package.json"));
  } catch {
    fail(
      `missing ${dependency.packageName} source checkout at ${sourceDir}; set ${dependency.sourceEnv} to override`,
    );
  }

  const manifest = JSON.parse(await readFile(path.join(sourceDir, "package.json"), "utf8"));
  if (!dependency.acceptedSourceNames.includes(manifest.name)) {
    fail(
      `expected ${dependency.acceptedSourceNames.join(" or ")} at ${sourceDir}, found ${manifest.name ?? "unnamed package"}`,
    );
  }
  return manifest;
}

function run(executable, args, cwd, capture = false) {
  const result = spawnSync(executable, args, {
    cwd,
    env: process.env,
    encoding: capture ? "utf8" : undefined,
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
  });
  if (result.status !== 0) {
    fail(`${executable} ${args.join(" ")} failed in ${cwd}`);
  }
  return capture ? result.stdout : "";
}

function fail(message) {
  process.stderr.write(`source dependency error: ${message}\n`);
  process.exit(1);
}
