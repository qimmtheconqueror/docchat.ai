"use client";

import { useEffect, useRef } from "react";
import { ArrowUp, Paperclip, Square } from "lucide-react";
import { DocumentCard } from "@/components/document/document-card";
import type { DocumentMetadata, ResourceLimits } from "@/types/chat";

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  onUpload: () => void;
  onRemoveDocument: () => void;
  streaming: boolean;
  disabled: boolean;
  limits: ResourceLimits;
  document: DocumentMetadata | null;
  documentUsed: boolean;
  variant: "expanded" | "compact";
}

export function ChatInput(props: Props) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const previousVariant = useRef(props.variant);
  useEffect(() => {
    if (!textarea.current) return;
    const changedVariant = previousVariant.current !== props.variant;
    previousVariant.current = props.variant;
    // Keep multiline controls steady while the submitted draft is streaming.
    if (props.streaming && !changedVariant) return;
    textarea.current.style.height = "auto";
    textarea.current.style.height = `${Math.min(textarea.current.scrollHeight, props.variant === "compact" ? 160 : 180)}px`;
  }, [props.value, props.variant, props.streaming]);

  const attachmentLabel = props.documentUsed ? "Use another PDF" : props.document ? "Replace PDF" : "Attach PDF";

  return <form className={`composer composer-${props.variant}`} data-has-document={!!props.document} aria-label="Chat composer" onSubmit={(event) => { event.preventDefault(); if (!props.disabled && !props.streaming) props.onSend(); }}>
    {props.document && <DocumentCard document={props.document} onRemove={props.onRemoveDocument} disabled={props.streaming} used={props.documentUsed} />}
    <label className="sr-only" htmlFor="message">Your message</label>
    <textarea id="message" ref={textarea} value={props.value} onChange={(event) => props.onChange(event.target.value)}
      placeholder={props.variant === "compact" ? props.document ? "Ask about your document…" : "Ask a follow-up question…" : props.document ? "Ask anything about your document…" : "Ask a question, or bring a PDF along…"}
      rows={props.variant === "compact" ? 1 : 2} maxLength={props.limits.messageChars} disabled={props.streaming}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          if (!props.disabled && !props.streaming) props.onSend();
        }
      }} aria-describedby="composer-help" />
    <div className="composer-toolbar">
      <div className="attachment-controls">
        <button type="button" className="attachment-button" onClick={props.onUpload} disabled={props.streaming} aria-label={attachmentLabel} aria-describedby="pdf-limits" title={props.documentUsed ? "Start a new conversation to use another PDF" : attachmentLabel}><Paperclip size={18} /><span>{attachmentLabel}</span></button>
        <span className="attachment-hint" id="pdf-limits"><span className="attachment-separator" aria-hidden="true">·</span>Up to {props.limits.pdfBytes / 1024 / 1024} MiB · {props.limits.pdfPages} pages</span>
      </div>
      <div className="composer-right"><span className="character-count">{props.value.length > props.limits.messageChars * 0.8 ? `${props.value.length}/${props.limits.messageChars}` : ""}</span>
        {props.streaming
          ? <button type="button" className="send-button stop-button" onClick={props.onStop} aria-label="Stop response" title="Stop response"><Square size={14} fill="currentColor" /></button>
          : <button type="submit" className="send-button" disabled={props.disabled || !props.value.trim()} aria-label="Send message" title="Send message"><ArrowUp size={19} /></button>}
      </div>
    </div>
  </form>;
}
