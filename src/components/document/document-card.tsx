import { FileText, LockKeyhole, X } from "lucide-react";
import type { DocumentMetadata } from "@/types/chat";

export function DocumentCard({ document, onRemove, disabled = false, used = false }: { document: DocumentMetadata; onRemove: () => void; disabled?: boolean; used?: boolean }) {
  return <div className="document-card" role="group" aria-label="Attached PDF">
    <span className="pdf-icon"><FileText size={20} strokeWidth={1.6} /></span>
    <div className="document-info">
      <p className="document-name" title={document.name}>{document.name}</p>
      <p className="document-details" aria-live="polite">{(document.size / 1024).toFixed(0)} KiB <span>·</span> {document.pages ? `${document.pages} ${document.pages === 1 ? "page" : "pages"}` : "Validates when sent"}</p>
    </div>
    {used ? <span className="document-lock" role="img" aria-label="PDF retained for this conversation" title="Start a new conversation to use another PDF"><LockKeyhole size={15} /></span>
      : <button type="button" className="icon-button" onClick={onRemove} disabled={disabled} aria-label="Remove PDF" title="Remove PDF"><X size={17} /></button>}
  </div>;
}
