"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, Info, Plus, UploadCloud, X } from "lucide-react";
import { ChatEmptyState } from "@/components/chat/chat-empty-state";
import { ChatInput } from "@/components/chat/chat-input";
import { ChatMessage } from "@/components/chat/chat-message";
import { LimitsPrivacyDialog } from "@/components/chat/limits-privacy-dialog";
import { DOCUMENT_CONTEXT_MESSAGE, useChat } from "@/hooks/use-chat";

export function ChatContainer() {
  const chat = useChat();
  const [draft, setDraft] = useState("");
  const [dragging, setDragging] = useState(false);
  const [nearBottom, setNearBottom] = useState(true);
  const dragDepth = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const privacyDialog = useRef<HTMLDialogElement>(null);
  const pendingPrompt = useRef("");
  const hasConversation = chat.messages.length > 0;

  useEffect(() => {
    const area = scrollArea.current;
    if (area && nearBottom) area.scrollTop = area.scrollHeight;
  }, [chat.messages, chat.error, chat.availability, nearBottom]);

  useEffect(() => {
    const area = scrollArea.current;
    if (!area || !nearBottom) return;
    const observer = new ResizeObserver(() => { area.scrollTop = area.scrollHeight; });
    observer.observe(area);
    return () => observer.disconnect();
  }, [hasConversation, nearBottom]);

  function focusInput() { document.getElementById("message")?.focus(); }
  function upload(prompt = "") {
    if (chat.documentUsed) { chat.reportError(DOCUMENT_CONTEXT_MESSAGE, "new-conversation"); return; }
    pendingPrompt.current = prompt;
    fileInput.current?.click();
  }
  function reset() {
    chat.reset();
    setDraft("");
    pendingPrompt.current = "";
    setNearBottom(true);
    requestAnimationFrame(focusInput);
  }
  async function attach(files: FileList | File[] | null) {
    if (!files?.length) return;
    if (files.length !== 1) { chat.reportError("Please attach one PDF per conversation."); return; }
    try {
      if (await chat.attach(files[0])) {
        if (pendingPrompt.current) setDraft(pendingPrompt.current);
        pendingPrompt.current = "";
        setNearBottom(true);
        focusInput();
      }
    } catch { chat.reportError("The file could not be read. Please select it again."); }
  }
  function suggest(prompt: string, requiresDocument: boolean) {
    if (requiresDocument && !chat.document) upload(prompt);
    else { setDraft(prompt); focusInput(); }
  }
  function send() {
    if (chat.send(draft)) { setDraft(""); setNearBottom(true); }
  }

  const notices = <>
    {chat.availability === "unavailable" && <div className="service-notice" role="status"><span>This demo is temporarily unavailable. Your draft stays here.</span><button onClick={() => void chat.checkHealth()}>Check again</button></div>}
    {chat.error && <div className="error-notice" role="alert" aria-label="Message error">
      <div><strong>{chat.error.action ? "One PDF per conversation" : "We couldn't complete that request"}</strong><p>{chat.error.message}</p>
        {chat.error.retryAfter && <small>Try again in about {chat.error.retryAfter >= 3600 ? Math.ceil(chat.error.retryAfter / 3600) + " hours" : Math.ceil(chat.error.retryAfter / 60) + " minute(s)"}.</small>}
      </div>
      <div className="error-actions">
        {chat.error.action ? <button className="text-button" onClick={reset}>New conversation</button>
          : chat.canRetry && <button className="text-button" onClick={chat.retry} disabled={!!chat.error.retryAfter || chat.availability !== "ready"}>Retry</button>}
        <button className="icon-button" aria-label="Dismiss error" onClick={chat.clearError}><X size={17} /></button>
      </div>
    </div>}
  </>;

  return <div className="app-shell"
    onDragEnter={event => {
      event.preventDefault();
      if (event.dataTransfer.types.includes("Files")) { dragDepth.current++; setDragging(true); }
    }}
    onDragOver={event => event.preventDefault()}
    onDragLeave={event => {
      event.preventDefault();
      dragDepth.current--;
      if (dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false); }
    }}
    onDrop={event => {
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      pendingPrompt.current = "";
      if (!chat.isStreaming) void attach(event.dataTransfer.files);
    }}>
    <a className="skip-link" href="#message">Skip to message input</a>
    <input ref={fileInput} className="sr-only" type="file" tabIndex={-1} accept="application/pdf,.pdf" aria-label="Upload PDF file"
      onChange={event => { void attach(event.target.files); event.target.value = ""; }} />

    <div className="page-utilities">
      {hasConversation && <button className="utility-button new-conversation" onClick={reset}><Plus size={17} /><span>New conversation</span></button>}
      <button className="utility-button privacy-utility" onClick={() => privacyDialog.current?.showModal()}><Info size={16} /><span>Limits &amp; Privacy</span></button>
    </div>

    <main className={"main-panel " + (hasConversation ? "has-conversation" : "is-empty")}>
      {hasConversation ? <div className="conversation-scroll" ref={scrollArea} onScroll={() => {
        const area = scrollArea.current;
        if (area) setNearBottom(area.scrollHeight - area.scrollTop - area.clientHeight < 100);
      }}>
        <div className="message-list" aria-label="Conversation" aria-busy={chat.isStreaming}>
          {chat.messages.map((message, index) => <ChatMessage key={message.id} message={message}
            onRetry={index === chat.messages.length - 1 && chat.canRetry && !chat.error && chat.availability === "ready" ? chat.retry : undefined} />)}
          {notices}
          <div role="status" className="sr-only">{chat.isStreaming ? "Generating response. Use Stop response to cancel." : "Response finished."}</div>
        </div>
      </div> : <ChatEmptyState onSuggest={suggest} />}

      <div className="composer-area">
        {!nearBottom && hasConversation && <button className="scroll-bottom icon-button" onClick={() => setNearBottom(true)} aria-label="Scroll to latest message"><ArrowDown size={18} /></button>}
        <div className="composer-inner">
          {!hasConversation && notices}
          <ChatInput value={draft} onChange={setDraft} onSend={send} onStop={chat.stop}
            onUpload={() => upload()} onRemoveDocument={() => { chat.removeDocument(); focusInput(); }} document={chat.document} documentUsed={chat.documentUsed} limits={chat.limits}
            variant={hasConversation ? "compact" : "expanded"}
            streaming={chat.isStreaming} disabled={chat.availability !== "ready" || !!chat.needsRetry || !!chat.error?.retryAfter} />
          <div className="composer-meta">
            <span id="composer-help" className={hasConversation ? "sr-only" : undefined}>Enter to send <span aria-hidden="true">·</span> Shift + Enter for a new line</span>
            <span className="powered-by">Powered by Gemini</span>
          </div>
          <p className="privacy-note">{hasConversation ? "AI may make mistakes. " : "DocChat.AI may make mistakes. Files are processed by Gemini. "}<button onClick={() => privacyDialog.current?.showModal()}>Don&apos;t upload sensitive information.</button></p>
          {!hasConversation && <p className="author-credit">Created by <a href="https://github.com/qimmtheconqueror" target="_blank" rel="noopener noreferrer">Aqim Kurnia</a></p>}
        </div>
      </div>
    </main>

    {dragging && <div className="drop-overlay">
      <div><UploadCloud size={34} strokeWidth={1.5} /><h2>{chat.isStreaming ? "Finish this response first" : "Drop a PDF to get started"}</h2>
        <p>One PDF · Up to {chat.limits.pdfBytes / 1024 / 1024} MiB · {chat.limits.pdfPages} pages</p>
        <p>{chat.documentUsed ? DOCUMENT_CONTEXT_MESSAGE : "Add a PDF as context. Your conversation stays here."}</p>
      </div>
    </div>}
    <LimitsPrivacyDialog dialogRef={privacyDialog} limits={chat.limits} />
  </div>;
}
