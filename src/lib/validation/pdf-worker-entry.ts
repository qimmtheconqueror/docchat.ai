// Node-only worker entry. Built separately; never imported by application code.
import { parentPort, workerData } from "node:worker_threads";
import { PDFDocument, PDFDict, PDFName } from "pdf-lib";

if (!parentPort) throw new Error("PDF worker requires a parent port.");
const port = parentPort;

const advance = (stage: string) => {
  // Parser code and dependencies have already initialized inside this bundle.
  port.postMessage({ type: "stage", stage, dependencyResolved: true });
};

async function inspectPdf() {
  try {
    advance("worker-bootstrap");
    advance("dependency-load");
    advance("pdf-parse");
    const { bytes } = workerData as { bytes: Uint8Array };
    const pdf = await PDFDocument.load(bytes, { throwOnInvalidObject: true, updateMetadata: false });
    advance("pdf-structure");
    if (!(pdf.catalog instanceof PDFDict)) {
      port.postMessage({ type: "failure", kind: "document", errorCode: "PDF_PARSE_ERROR" });
      return;
    }
    if (pdf.isEncrypted) {
      port.postMessage({ type: "failure", kind: "document", errorCode: "PDF_ENCRYPTED" });
      return;
    }
    const form = pdf.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
    if (form?.has(PDFName.of("XFA"))) {
      port.postMessage({ type: "failure", kind: "document", errorCode: "PDF_XFA_UNSUPPORTED" });
      return;
    }
    advance("page-count");
    port.postMessage({ type: "result", pages: pdf.getPageCount() });
  } catch (error) {
    // pdf-lib's ES5 Error subclasses lose their prototype/name on Node 24.
    // Recognize known parser messages internally, then discard the message.
    let documentCode: string | undefined;
    if (error instanceof Error && error.name === "Error") {
      if (/^Input document to .PDFDocument\.load. is encrypted\./.test(error.message)) documentCode = "PDF_ENCRYPTED";
      else if (/^(Failed to parse (PDF document|number) \(line:|Trying to parse invalid object:|Missing catalog \(ref=|Expected instance of |Unrecognized stream type:|Attempted to convert PDFArray with |Attempted to convert ".* to a date, but it does not match the PDF date string format\.)/.test(error.message)) documentCode = "PDF_PARSE_ERROR";
      else if (error.message.endsWith(" stream encoding not supported") || error.message.includes(" due to corrupt page tree:")) documentCode = "PDF_PARSE_ERROR";
    }
    port.postMessage({
      type: "failure", kind: documentCode ? "document" : "internal",
      errorName: error instanceof Error ? error.name : undefined,
      errorCode: documentCode || (error && typeof error === "object" && "code" in error ? error.code : undefined),
    });
  }
}

void inspectPdf();
