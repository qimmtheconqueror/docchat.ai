import { ArrowUpFromLine, FilePlus2 } from "lucide-react";

export function PdfUpload({ onClick, disabled, maxMb, maxPages }: { onClick: () => void; disabled: boolean; maxMb: number; maxPages: number }) {
  return <button className="pdf-upload" onClick={onClick} disabled={disabled}>
    <span className="upload-symbol"><FilePlus2 size={22} strokeWidth={1.5} /></span>
    <span className="upload-title">Add a little context</span>
    <span className="upload-description">Drop a PDF here to explore<br />what&apos;s inside.</span>
    <span className="upload-action"><ArrowUpFromLine size={13} /> Upload PDF</span>
    <span className="upload-limit">Up to {maxMb} MiB · {maxPages} pages</span>
  </button>;
}
