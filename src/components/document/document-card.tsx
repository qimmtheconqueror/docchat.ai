import { FileText, ShieldCheck, X } from "lucide-react";
import type { DocumentMetadata } from "@/types/chat";

export function DocumentCard({ document, onRemove, disabled = false }: { document: DocumentMetadata; onRemove: () => void; disabled?: boolean }) {
  return <div className="document-card">
    <div className="document-card-top">
      <span className="pdf-icon"><FileText size={20} /></span>
      <button className="icon-button" onClick={onRemove} disabled={disabled} aria-label="Remove PDF and reset conversation" title="Remove PDF and reset conversation"><X size={15} /></button>
    </div>
    <p className="document-name" title={document.name}>{document.name}</p>
    <p className="document-details">{(document.size / 1024).toFixed(0)} KB <span>·</span> {document.pages ? `${document.pages} pages` : "Validates when sent"}</p>
    <div className="document-memory"><ShieldCheck size={12} /> In this session only</div>
  </div>;
}
