import "server-only";
import { randomUUID } from "node:crypto";
import { Worker, type WorkerOptions } from "node:worker_threads";
import { AppError } from "@/lib/errors";

const stages = ["worker-create", "worker-bootstrap", "dependency-resolve", "dependency-load", "pdf-parse", "pdf-structure", "page-count"] as const;
type Stage = typeof stages[number];
type Failure = "document" | "internal" | "timeout" | "resource";
const errorNames = new Set(["Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError"]);
const errorCodes = new Set([
  "MODULE_NOT_FOUND", "ERR_MODULE_NOT_FOUND", "ERR_WORKER_INIT_FAILED", "ERR_WORKER_OUT_OF_MEMORY",
  "ERR_WORKER_UNSUPPORTED_OPERATION", "ERR_WORKER_INVALID_EXEC_ARGV", "ERR_INVALID_ARG_TYPE",
  "ERR_INVALID_ARG_VALUE", "ERR_OUT_OF_RANGE", "ERR_DLOPEN_FAILED", "ENOENT", "EACCES", "EPERM",
  "EAGAIN", "ENOMEM", "PDF_ENCRYPTED", "PDF_XFA_UNSUPPORTED", "PDF_PARSE_ERROR",
]);

// Fixed program, no interpolated document data. Resolve inside the worker so
// Webpack cannot replace the package path with a numeric module identifier.
const program = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
let stage = 'worker-bootstrap';
let dependencyResolved = false;
const advance = (value) => {
  stage = value;
  parentPort.postMessage({ type: 'stage', stage, dependencyResolved });
};
(async () => {
  let library;
  try {
    advance(stage);
    const { createRequire } = require('node:module');
    const { join } = require('node:path');
    advance('dependency-resolve');
    const load = createRequire(join(workerData.root, 'package.json'));
    const entry = load.resolve('pdf-lib');
    dependencyResolved = true;
    advance('dependency-load');
    library = load(entry);
    advance('pdf-parse');
    const { PDFDocument, PDFDict, PDFName } = library;
    const pdf = await PDFDocument.load(workerData.bytes, { throwOnInvalidObject: true, updateMetadata: false });
    advance('pdf-structure');
    if (!(pdf.catalog instanceof PDFDict)) {
      parentPort.postMessage({ type: 'failure', kind: 'document', errorCode: 'PDF_PARSE_ERROR' });
      return;
    }
    if (pdf.isEncrypted) {
      parentPort.postMessage({ type: 'failure', kind: 'document', errorCode: 'PDF_ENCRYPTED' });
      return;
    }
    const form = pdf.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
    if (form?.has(PDFName.of('XFA'))) {
      parentPort.postMessage({ type: 'failure', kind: 'document', errorCode: 'PDF_XFA_UNSUPPORTED' });
      return;
    }
    advance('page-count');
    parentPort.postMessage({ type: 'result', pages: pdf.getPageCount() });
  } catch (error) {
    // pdf-lib 1.17.1's ES5 Error subclasses lose their prototype/name on Node 24.
    // Recognize only known parser message prefixes, then discard the message.
    // Unknown exceptions and failures before parser initialization stay internal.
    let documentCode;
    if (library && error instanceof Error && error.name === 'Error') {
      if (/^Input document to .PDFDocument\.load. is encrypted\./.test(error.message)) documentCode = 'PDF_ENCRYPTED';
      else if (/^(Failed to parse (PDF document|number) \(line:|Trying to parse invalid object:|Missing catalog \(ref=|Expected instance of |Unrecognized stream type:|Attempted to convert PDFArray with |Attempted to convert ".* to a date, but it does not match the PDF date string format\.)/.test(error.message)) documentCode = 'PDF_PARSE_ERROR';
      else if (error.message.endsWith(' stream encoding not supported') || error.message.includes(' due to corrupt page tree:')) documentCode = 'PDF_PARSE_ERROR';
    }
    parentPort.postMessage({
      type: 'failure', kind: documentCode ? 'document' : 'internal',
      errorName: error?.name, errorCode: documentCode || error?.code,
    });
  }
})();
`;

function safeField(value: unknown, allowed: Set<string>): string | null {
  return typeof value === "string" ? allowed.has(value) ? value : "Unknown" : null;
}

function validationError(kind: Failure) {
  if (kind === "document") {
    return new AppError(400, "PDF_UNREADABLE", "This PDF is corrupt, password-protected, or unsupported. Export an unencrypted PDF and try again.");
  }
  if (kind === "timeout" || kind === "resource") {
    return new AppError(503, "PDF_VALIDATION_UNAVAILABLE", "PDF validation is temporarily unavailable. Please try again later.");
  }
  return new AppError(500, "PDF_VALIDATION_UNAVAILABLE", "PDF validation is temporarily unavailable. Please try again later.");
}

// Inject only the worker boundary/deadline for local failure tests. No route or
// environment variable can enable a mock worker or bypass validation.
export function createPdfPageCounter(
  createWorker: (source: string, options: WorkerOptions) => Worker = (source, options) => new Worker(source, options),
  deadlineMs = 5000,
) {
  return function countPages(bytes: Uint8Array): Promise<number> {
    return new Promise((resolve, reject) => {
      const started = performance.now();
      const diagnosticId = randomUUID();
      let stage: Stage = "worker-create";
      let initialization = "not-created";
      let dependencyResolved: boolean | null = null;
      let settled = false;
      let failureKind: Failure | undefined;
      let terminationRequested = false;
      let worker: Worker | undefined;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const diagnostics = (event: string, fields: Record<string, unknown>) => ({
        event, diagnosticId, stage, initialization, dependencyResolved,
        elapsedMs: Math.round(performance.now() - started),
        nodeVersion: process.version, platform: process.platform,
        deploymentCommit: /^[a-f0-9]{7,40}$/i.test(process.env.VERCEL_GIT_COMMIT_SHA ?? "")
          ? process.env.VERCEL_GIT_COMMIT_SHA : "unknown",
        ...fields,
      });
      const terminate = () => {
        terminationRequested = true;
        void worker?.terminate().catch(() => {
          console.error(JSON.stringify(diagnostics("pdf_validation_termination_failure", {})));
        });
      };
      const fail = (kind: Failure, errorName?: unknown, errorCode?: unknown, exitCode: number | null = null) => {
        if (settled) return;
        settled = true;
        failureKind = kind;
        clearTimeout(timeout);
        const details = diagnostics("pdf_validation_failure", {
          category: kind, errorName: safeField(errorName, errorNames), errorCode: safeField(errorCode, errorCodes),
          workerExitCode: exitCode,
          timeoutCategory: kind === "timeout" ? initialization === "ready" ? "processing" : "initialization" : null,
        });
        if (kind === "document") console.warn(JSON.stringify(details));
        else console.error(JSON.stringify(details));
        if (exitCode === null) terminate();
        reject(validationError(kind));
      };

      try {
        worker = createWorker(program, {
          eval: true,
          // next.config.ts explicitly traces the external parser and dependencies.
          workerData: { bytes, root: process.cwd() },
          resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16, stackSizeMb: 2 },
          stdout: true, stderr: true,
        });
        initialization = "created";
        stage = "worker-bootstrap";
        // Third-party output can contain document data; never forward it.
        worker.stdout?.resume();
        worker.stderr?.resume();
        worker.once("online", () => { initialization = "online"; });
        worker.on("message", (message: unknown) => {
          if (settled) return;
          if (!message || typeof message !== "object" || !("type" in message)) return fail("internal");
          if (message.type === "stage" && "stage" in message && stages.includes(message.stage as Stage) &&
              "dependencyResolved" in message && typeof message.dependencyResolved === "boolean") {
            stage = message.stage as Stage;
            dependencyResolved = message.dependencyResolved;
            if (stage === "pdf-parse") initialization = "ready";
          } else if (message.type === "result" && "pages" in message && typeof message.pages === "number" &&
                     Number.isSafeInteger(message.pages) && message.pages >= 0 && initialization === "ready") {
            settled = true;
            clearTimeout(timeout);
            terminate();
            resolve(message.pages);
          } else if (message.type === "failure" && "kind" in message && ["document", "internal"].includes(String(message.kind))) {
            // Only an initialized parser may identify invalid document input.
            const kind = message.kind === "document" && initialization === "ready" ? "document" : "internal";
            fail(kind, "errorName" in message ? message.errorName : undefined, "errorCode" in message ? message.errorCode : undefined);
          } else fail("internal");
        });
        worker.once("error", (error: Error & { code?: string }) => {
          fail(error.code === "ERR_WORKER_OUT_OF_MEMORY" ? "resource" : "internal", error.name, error.code);
        });
        worker.once("exit", code => {
          if (!settled) fail("internal", undefined, undefined, code);
          else if (failureKind) {
            const details = JSON.stringify(diagnostics("pdf_validation_worker_exit", {
              category: failureKind, workerExitCode: code, terminationRequested,
            }));
            if (failureKind === "document") console.warn(details);
            else console.error(details);
          }
        });
        timeout = setTimeout(() => fail("timeout"), deadlineMs);
      } catch (error) {
        fail("internal", error instanceof Error ? error.name : undefined,
          error && typeof error === "object" && "code" in error ? error.code : undefined);
      }
    });
  };
}

export const countPdfPages = createPdfPageCounter();
