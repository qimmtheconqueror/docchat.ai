import { ArrowUpRight, BookOpenText, CircleHelp, FileText, MessageSquare, Plus, X } from "lucide-react";
import { DocumentCard } from "@/components/document/document-card";
import { PdfUpload } from "@/components/document/pdf-upload";
import type { DocumentMetadata, ResourceLimits } from "@/types/chat";

interface Props {
  document: DocumentMetadata | null;
  limits: ResourceLimits;
  messages: number;
  disabled: boolean;
  onNew: () => void;
  onUpload: () => void;
  onRemove: () => void;
  onPrivacy: () => void;
  onClose?: () => void;
}

export function ChatSidebar(props: Props) {
  return <div className="sidebar-inner">
    <div className="sidebar-brand"><span className="brand-icon"><BookOpenText size={21} /></span><span>docchat<span className="brand-ai">ai</span></span>
      {props.onClose && <button className="icon-button drawer-close" aria-label="Close sidebar" onClick={props.onClose}><X size={19} /></button>}
    </div>
    <button className="new-chat" onClick={props.onNew}><Plus size={17} /> New conversation <span>↗</span></button>
    <div className="sidebar-section-label">WORKSPACE</div>
    <div className="session-row"><MessageSquare size={16} /><span>{props.document ? "Document conversation" : "General conversation"}</span><span className="session-dot" /></div>
    <div className="sidebar-document-heading"><span>YOUR DOCUMENT</span><FileText size={12} /></div>
    {props.document
      ? <DocumentCard document={props.document} onRemove={props.onRemove} disabled={props.disabled} />
      : <PdfUpload onClick={props.onUpload} disabled={props.disabled} maxMb={props.limits.pdfBytes / 1024 / 1024} maxPages={props.limits.pdfPages} />}
    <p className="sidebar-hint">One document, a world of questions.<br />{props.limits.requestsPerMinute} requests/min · {props.limits.requestsPerDay}/day per network</p>
    <div className="sidebar-bottom">
      <div className="session-note"><span className="session-note-dot" /><div><strong>Just this session</strong><span>{props.messages ? `${props.messages} messages · ` : ""}Cleared when you refresh</span></div></div>
      <button className="privacy-button" onClick={props.onPrivacy}><CircleHelp size={15} /> Privacy & how it works <ArrowUpRight size={13} /></button>
      <div className="sidebar-footer"><span className="avatar">D</span><div><strong>Your workspace</strong><span>Personal demo</span></div><span className="demo-tag">MVP</span></div>
    </div>
  </div>;
}
