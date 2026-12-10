// Checks the committed API Extractor report (etc/workflow-editor.api.md), the
// reviewed public-API contract, against a fresh extraction.
//
// tsup emits shared declaration chunks with content-hash file names such as
// `dist/core-execution-C7-BRp2I.d.ts`. API Extractor quotes those names in its
// `ae-forgotten-export` notes, so a dependency or bundler update that only
// re-hashes a chunk used to fail the check although the public API was
// unchanged. Both reports are compared with chunk hashes normalized away; any
// other difference still fails and must be reviewed with `bun run api:extract`.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const reportName = "workflow-editor.api.md";
const committedPath = path.join(rootDir, "etc", reportName);
const generatedPath = path.join(rootDir, "temp", reportName);

// `dist/<chunk>-<8-character hash>.d.ts` -> `dist/<chunk>.d.ts`
const chunkHash = /(dist\/[\w.-]+?)-[\w-]{8}\.d\.ts/g;

export function normalizeApiReport(text) {
  return text.replace(/\r\n/g, "\n").replace(chunkHash, "$1.d.ts");
}

function runExtractor() {
  rmSync(generatedPath, { force: true });
  try {
    // Non-local mode writes the fresh report to temp/ and leaves etc/ alone.
    execFileSync("bunx", ["api-extractor", "run"], {
      cwd: rootDir,
      stdio: "pipe",
      encoding: "utf8",
    });
    return "";
  } catch (error) {
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    // A changed report is judged below; any other extractor failure is fatal.
    if (!output.includes("You have changed the API signature")) {
      process.stderr.write(output);
      throw new Error("API Extractor failed");
    }
    return output;
  }
}

if (import.meta.main ?? process.argv[1] === fileURLToPath(import.meta.url)) {
  runExtractor();
  if (!existsSync(generatedPath)) {
    throw new Error(`API Extractor did not write ${path.relative(rootDir, generatedPath)}`);
  }
  const committed = normalizeApiReport(readFileSync(committedPath, "utf8"));
  const generated = normalizeApiReport(readFileSync(generatedPath, "utf8"));
  if (committed !== generated) {
    console.error(
      `The public API changed: ${path.relative(rootDir, generatedPath)} differs from ` +
        `etc/${reportName} beyond declaration-chunk hashes.\n` +
        "Review the change and run `bun run api:extract` to update the committed report.",
    );
    try {
      execFileSync(
        "git",
        ["--no-pager", "diff", "--no-index", "--stat", committedPath, generatedPath],
        {
          cwd: rootDir,
          stdio: "inherit",
        },
      );
    } catch {
      // git diff --no-index exits non-zero when the files differ.
    }
    process.exit(1);
  }
  console.log(`API report matches etc/${reportName} (declaration-chunk hashes ignored).`);
}
