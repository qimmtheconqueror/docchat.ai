import "server-only";
import { Worker } from "node:worker_threads";
import { AppError } from "@/lib/errors";

// Fixed program, no interpolated user input. Isolating the parser bounds work
// and keeps third-party diagnostic output out of shared application logs.
const program = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { PDFDocument, PDFDict, PDFName } = createRequire(join(workerData.root, 'package.json'))('pdf-lib');
(async () => {
  try {
    const pdf = await PDFDocument.load(workerData.bytes, { throwOnInvalidObject: true, updateMetadata: false });
    if (pdf.isEncrypted) throw new Error('encrypted');
    const form = pdf.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
    if (form?.has(PDFName.of('XFA'))) throw new Error('unsupported');
    parentPort.postMessage({ pages: pdf.getPageCount() });
  } catch {
    parentPort.postMessage({ invalid: true });
  }
})();
`;

function unreadable() {
  return new AppError(400, "PDF_UNREADABLE", "This PDF is corrupt, password-protected, or unsupported. Export an unencrypted PDF and try again.");
}

export function countPdfPages(bytes: Uint8Array): Promise<number> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(program, {
      eval: true,
      // Resolution happens inside the worker, outside Webpack's module IDs.
      // next.config.ts explicitly traces this external package and its dependencies.
      workerData: { bytes, root: process.cwd() },
      resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16, stackSizeMb: 2 },
      stdout: true,
      stderr: true,
    });
    worker.stdout?.resume();
    worker.stderr?.resume();
    let settled = false;
    const timeout = setTimeout(() => finish(undefined), 5000);
    const finish = (pages: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      void worker.terminate();
      if (typeof pages === "number" && Number.isSafeInteger(pages) && pages >= 0) resolve(pages);
      else reject(unreadable());
    };
    worker.once("message", (message: unknown) => finish(message && typeof message === "object" && "pages" in message ? message.pages : undefined));
    worker.once("error", () => finish(undefined));
    worker.once("exit", () => { if (!settled) finish(undefined); });
  });
}
