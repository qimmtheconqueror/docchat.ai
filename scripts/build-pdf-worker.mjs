import { build } from "esbuild";
import { isBuiltin } from "node:module";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const artifact = resolve(root, "generated/pdf-worker.cjs");

async function main() {
  if (process.argv.includes("--verify-trace")) {
    const tracePath = resolve(root, ".next/server/app/api/chat/route.js.nft.json");
    const trace = JSON.parse(await readFile(tracePath, "utf8"));
    if (!trace.files.some(file => resolve(dirname(tracePath), file) === artifact) || !(await stat(artifact)).isFile()) {
      throw new Error("PDF worker artifact is missing from the chat deployment trace.");
    }
    console.log("PDF worker artifact verified in /api/chat deployment trace.");
    return;
  }

  const result = await build({
    absWorkingDir: root,
    entryPoints: ["src/lib/validation/pdf-worker-entry.ts"],
    outfile: "generated/pdf-worker.cjs",
    bundle: true,
    platform: "node",
    target: "node24",
    format: "cjs",
    mainFields: ["main"],
    packages: "bundle",
    metafile: true,
    write: false,
    sourcemap: false,
    legalComments: "inline",
    logLevel: "silent",
  });
  if (result.warnings.length || result.outputFiles.length !== 1) throw new Error("PDF worker bundling did not produce one verified artifact.");
  const output = Object.values(result.metafile.outputs);
  if (output.length !== 1 || output[0].imports.some(item => !item.external || !isBuiltin(item.path))) {
    throw new Error("PDF worker must not depend on external third-party modules.");
  }
  const inputs = Object.keys(result.metafile.inputs).map(file => file.replaceAll("\\", "/"));
  for (const dependency of ["pdf-lib", "@pdf-lib/standard-fonts", "@pdf-lib/upng", "pako", "tslib"]) {
    if (!inputs.some(file => file.includes(`node_modules/${dependency}/`))) {
      throw new Error(`PDF worker bundle is missing required dependency: ${dependency}.`);
    }
  }
  await mkdir(dirname(artifact), { recursive: true });
  await writeFile(artifact, result.outputFiles[0].contents);
  if (!(await stat(artifact)).size) throw new Error("PDF worker artifact was not generated.");
  console.log("Built self-contained PDF worker for Node 24 (Node built-ins only at runtime).");
}

main().catch(() => {
  // Build tooling errors can carry local paths; report a fixed failure publicly.
  console.error("PDF worker build/trace verification failed. Check the build dependency installation and worker source.");
  process.exitCode = 1;
});
