import "server-only";
import { AppError } from "@/lib/errors";
import { countPdfPages } from "@/lib/validation/pdf-worker";
import type { ResourceLimits } from "@/types/chat";

export interface ValidatedPdf {
  base64: string;
  pages: number;
}

export async function validatePdf(file: File, limits: ResourceLimits): Promise<ValidatedPdf> {
  if (file.type !== "application/pdf" || !/\.pdf$/i.test(file.name) || file.name.length > 255) {
    throw new AppError(400, "PDF_TYPE", "Only PDF files (.pdf) are supported.");
  }
  if (!file.size || file.size > limits.pdfBytes) {
    throw new AppError(413, "PDF_SIZE", `Choose a non-empty PDF under ${(limits.pdfBytes / 1024 / 1024).toFixed(1)} MiB.`);
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!/^%PDF-(1\.[0-7]|2\.0)[\r\n\s]/.test(bytes.subarray(0, 10).toString("ascii")) ||
      !bytes.subarray(-1024).toString("ascii").includes("%%EOF")) {
    throw new AppError(400, "PDF_SIGNATURE", "This file is not a complete PDF. Please export it again.");
  }
  const pages = await countPdfPages(bytes);
  if (!pages || pages > limits.pdfPages) {
    throw new AppError(400, "PDF_PAGES", `Choose a PDF with 1–${limits.pdfPages} pages.`);
  }
  return { base64: bytes.toString("base64"), pages };
}
