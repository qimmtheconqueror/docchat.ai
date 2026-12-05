"use client";

import { useEffect, useRef } from "react";
import { ArrowUp, FileText, Paperclip, Square } from "lucide-react";

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  onUpload: () => void;
  streaming: boolean;
  disabled: boolean;
  maxLength: number;
  filename?: string;
}

export function ChatInput(props: Props) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!textarea.current) return;
    textarea.current.style.height = "auto";
    textarea.current.style.height = `${Math.min(textarea.current.scrollHeight, 160)}px`;
  }, [props.value]);

  return <form className="composer" onSubmit={(event) => { event.preventDefault(); props.onSend(); }}>
    {props.filename && <div className="composer-document"><FileText size={12} /><span>{props.filename}</span><span className="attachment-dot" /> Attached</div>}
    <label className="sr-only" htmlFor="message">Your message</label>
    <textarea id="message" ref={textarea} value={props.value} onChange={(event) => props.onChange(event.target.value)}
      placeholder={props.filename ? "Ask anything about your document…" : "Ask a question, or bring a PDF along…"}
      rows={1} maxLength={props.maxLength} disabled={props.streaming}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); props.onSend(); }
      }} aria-describedby="composer-help" />
    <div className="composer-toolbar">
      <button type="button" className="attachment-button" onClick={props.onUpload} disabled={props.streaming} aria-label="Attach PDF" title="Attach a PDF (starts a new conversation)"><Paperclip size={17} /><span>Attach PDF</span></button>
      <div className="composer-right"><span className="character-count">{props.value.length > props.maxLength * 0.8 ? `${props.value.length}/${props.maxLength}` : ""}</span>
        {props.streaming
          ? <button type="button" className="send-button stop-button" onClick={props.onStop} aria-label="Stop response" title="Stop response"><Square size={14} fill="currentColor" /></button>
          : <button type="submit" className="send-button" disabled={props.disabled || !props.value.trim()} aria-label="Send message" title="Send message"><ArrowUp size={19} /></button>}
      </div>
    </div>
  </form>;
}
