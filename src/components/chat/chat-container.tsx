"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUpRight, BookOpenText, Check, FileText, Lightbulb, Menu, MessageSquare, Moon, ScanText, ShieldCheck, Sun, UploadCloud, X } from "lucide-react";
import { ChatInput } from "@/components/chat/chat-input";
import { ChatMessage } from "@/components/chat/chat-message";
import { ChatSidebar } from "@/components/chat/chat-sidebar";
import { useChat } from "@/hooks/use-chat";

const suggestions = [
  { icon: ScanText, title: "Find the big picture", detail: "Turn a long PDF into a clear summary", prompt: "Summarize the key ideas in this document and highlight the most important takeaways.", document: true },
  { icon: FileText, title: "Read between the lines", detail: "Pull out key facts, figures, and insights", prompt: "Extract the key facts and figures from this document in a table. Include page references only when you can verify them.", document: true },
  { icon: Lightbulb, title: "Make something click", detail: "Break down a complex idea, simply", prompt: "Explain how large language models work using a simple everyday analogy.", document: false },
  { icon: MessageSquare, title: "Start with a spark", detail: "Think through an idea together", prompt: "Help me brainstorm a small, useful AI project I can build in a weekend.", document: false },
];

export function ChatContainer() {
  const chat = useChat();
  const [draft, setDraft] = useState("");
  const [dragging, setDragging] = useState(false);
  const [dark, setDark] = useState(false);
  const [nearBottom, setNearBottom] = useState(true);
  const dragDepth = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const sidebarDialog = useRef<HTMLDialogElement>(null);
  const privacyDialog = useRef<HTMLDialogElement>(null);
  const pendingPrompt = useRef("");

  useEffect(() => {
    if (!scrollArea.current) return;
    if (!chat.messages.length) scrollArea.current.scrollTop = 0;
    else if (nearBottom) scrollArea.current.scrollTop = scrollArea.current.scrollHeight;
  }, [chat.messages, nearBottom]);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setDark(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  function upload() { sidebarDialog.current?.close(); fileInput.current?.click(); }
  function reset() { chat.reset(); setDraft(""); pendingPrompt.current = ""; sidebarDialog.current?.close(); }
  async function attach(files: FileList | File[] | null) {
    if (!files?.length) return;
    if (files.length !== 1) { chat.reportError("Please attach one PDF per conversation."); return; }
    try {
      if (await chat.attach(files[0])) {
        setDraft(pendingPrompt.current);
        pendingPrompt.current = "";
        setNearBottom(true);
        document.getElementById("message")?.focus();
      }
    } catch { chat.reportError("The file could not be read. Please select it again."); }
  }
  function send() {
    if (chat.send(draft)) { setDraft(""); setNearBottom(true); }
  }
  const sidebarProps = {
    document: chat.document, limits: chat.limits, messages: chat.messages.length,
    disabled: chat.isStreaming, onNew: reset, onUpload: upload,
    onRemove: reset,
    onPrivacy: () => { sidebarDialog.current?.close(); privacyDialog.current?.showModal(); },
  };

  return <div className="app-shell" data-theme={dark ? "dark" : "light"}
    onDragEnter={(event) => { event.preventDefault(); if (event.dataTransfer.types.includes("Files")) { dragDepth.current++; setDragging(true); } }}
    onDragOver={(event) => event.preventDefault()}
    onDragLeave={(event) => { event.preventDefault(); dragDepth.current--; if (dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false); } }}
    onDrop={(event) => { event.preventDefault(); dragDepth.current = 0; setDragging(false); if (!chat.isStreaming) void attach(event.dataTransfer.files); }}>
    <a className="skip-link" href="#message">Skip to message input</a>
    <input ref={fileInput} className="sr-only" type="file" tabIndex={-1} accept="application/pdf,.pdf" aria-label="Upload PDF file"
      onChange={(event) => { void attach(event.target.files); event.target.value = ""; }} />
    <aside className="desktop-sidebar" aria-label="Workspace"><ChatSidebar {...sidebarProps} /></aside>
    <dialog className="sidebar-dialog" ref={sidebarDialog} aria-label="Workspace menu" onClick={(event) => { if (event.target === event.currentTarget) sidebarDialog.current?.close(); }}>
      <ChatSidebar {...sidebarProps} onClose={() => sidebarDialog.current?.close()} />
    </dialog>
    <main className="main-panel">
      <header className="topbar">
        <div className="topbar-left"><button className="icon-button mobile-menu" aria-label="Open sidebar" onClick={() => sidebarDialog.current?.showModal()}><Menu size={20} /></button>
          <span className="topbar-title">{chat.document ? "Document chat" : "Your workspace"}</span><span className="topbar-slash">/</span><span className="topbar-subtitle">{chat.document ? chat.document.name : "New conversation"}</span>
        </div>
        <div className="topbar-right"><span className="private-pill"><ShieldCheck size={12} /> Session only</span><button className="icon-button theme-button" onClick={() => setDark(!dark)} aria-label={dark ? "Use light theme" : "Use dark theme"} title={dark ? "Light theme" : "Dark theme"}>{dark ? <Sun size={17} /> : <Moon size={17} />}</button></div>
      </header>

      <div className="conversation-scroll" ref={scrollArea} onScroll={() => {
        const element = scrollArea.current;
        if (element) setNearBottom(element.scrollHeight - element.scrollTop - element.clientHeight < 100);
      }}>
        {!chat.messages.length ? <section className="welcome" aria-label="Welcome to DocChat AI">
          <div className="welcome-eyebrow"><span className="accent-line" /> A LITTLE CONTEXT. A LOT OF CLARITY.</div>
          <div className="welcome-symbol"><BookOpenText size={32} strokeWidth={1.3} /><span className="welcome-symbol-dot" /></div>
          <h1>Good questions.<br /><span>Clearer answers.</span></h1>
          <p className="welcome-description">A thinking partner for your ideas and your documents.<br className="desktop-break" /> Ask anything, or add a PDF and go a little deeper.</p>
          {chat.document && <div className="welcome-attached"><Check size={14} /> <span>{chat.document.name}</span> is ready to send</div>}
          <div className="suggestions-heading"><span>A FEW PLACES TO START</span><span className="suggestions-line" /></div>
          <div className="suggestion-grid">{suggestions.map((suggestion) => <button className="suggestion-card" key={suggestion.title} onClick={() => {
            if (suggestion.document && !chat.document) { pendingPrompt.current = suggestion.prompt; upload(); }
            else { setDraft(suggestion.prompt); document.getElementById("message")?.focus(); }
          }} disabled={chat.isStreaming}>
            <span className="suggestion-top"><suggestion.icon size={19} strokeWidth={1.5} /><ArrowUpRight className="suggestion-arrow" size={15} /></span>
            <strong>{suggestion.title}</strong><span className="suggestion-detail">{suggestion.detail}</span>
            {suggestion.document && <span className="suggestion-tag">WITH A PDF</span>}
          </button>)}</div>
          <div className="welcome-footnote"><span /> Space to think. Nothing saved here.</div>
        </section> : <div className="message-list" aria-label="Conversation" aria-busy={chat.isStreaming}>
          <div className="conversation-start"><span />{chat.document ? "A conversation with your document" : "A fresh conversation"}<span /></div>
          {chat.messages.map((message, index) => <ChatMessage key={message.id} message={message} onRetry={index === chat.messages.length - 1 && chat.canRetry && !chat.error?.retryAfter ? chat.retry : undefined} />)}
          <div role="status" className="sr-only">{chat.isStreaming ? "Generating response. Use Stop response to cancel." : "Response finished."}</div>
        </div>}
      </div>

      <div className="composer-area">
        {!nearBottom && chat.messages.length > 0 && <button className="scroll-bottom" onClick={() => setNearBottom(true)} aria-label="Scroll to latest message"><ArrowDown size={16} /></button>}
        <div className="composer-inner">
          {chat.availability === "unavailable" && <div className="service-notice" role="status"><span>This demo is temporarily unavailable. Your draft stays here.</span><button onClick={() => void chat.checkHealth()}>Check again</button></div>}
          {chat.error && <div className="error-notice" role="alert" aria-label="Message error"><div><strong>Let&apos;s try that again</strong><p>{chat.error.message}</p>{chat.error.retryAfter && <small>Wait about {chat.error.retryAfter >= 3600 ? `${Math.ceil(chat.error.retryAfter / 3600)} hours` : `${Math.ceil(chat.error.retryAfter / 60)} minute(s)`} before retrying.</small>}</div>
            <div className="error-actions">{chat.canRetry && <button onClick={chat.retry} disabled={!!chat.error.retryAfter || chat.availability !== "ready"}>Retry</button>}<button className="icon-button" aria-label="Dismiss error" onClick={chat.clearError}><X size={15} /></button></div></div>}
          <ChatInput value={draft} onChange={setDraft} onSend={send} onStop={chat.stop} onUpload={upload} streaming={chat.isStreaming}
            disabled={chat.availability !== "ready" || !!chat.needsRetry} maxLength={chat.limits.messageChars} filename={chat.document?.name} />
          <div className="composer-meta"><span id="composer-help"><span className="keyboard-hint">↵</span> to send <span className="meta-divider">·</span> Shift + Enter for a new line</span><span className="powered-by"><span className="provider-dot" /> Powered by Gemini</span></div>
          <p className="privacy-note">AI can make mistakes. Files are processed by Gemini. <button onClick={() => privacyDialog.current?.showModal()}>Don&apos;t upload sensitive information.</button></p>
        </div>
      </div>
    </main>

    {dragging && <div className="drop-overlay"><div><UploadCloud size={40} strokeWidth={1.3} /><h2>{chat.isStreaming ? "Finish this response first" : "A fresh perspective starts here"}</h2><p>Drop one PDF · Up to {chat.limits.pdfBytes / 1024 / 1024} MiB · {chat.limits.pdfPages} pages</p><small>Adding a document starts a new conversation.</small></div></div>}

    <dialog className="privacy-dialog" ref={privacyDialog} aria-labelledby="privacy-title" onClick={(event) => { if (event.target === event.currentTarget) privacyDialog.current?.close(); }}>
      <div className="privacy-dialog-header"><span className="brand-icon"><ShieldCheck size={22} /></span><button className="icon-button" onClick={() => privacyDialog.current?.close()} aria-label="Close privacy notice"><X size={20} /></button></div>
      <h2 id="privacy-title">A little about your privacy</h2>
      <p>Your chat and PDF stay in this tab&apos;s memory. Refreshing or starting a new conversation clears them from the app. DocChat does not save your conversations or documents to a database.</p>
      <p>Each question sends recent messages and your attached PDF to Google Gemini for processing. Google may retain and use Free Tier content to improve its products. <strong>Please use public or sample documents and never upload confidential or sensitive information.</strong></p>
      <p>Demo allowance: {chat.limits.requestsPerMinute} requests per rolling minute and {chat.limits.requestsPerDay} per UTC day for your network. The shared demo allows {chat.limits.globalRequestsPerMinute} per rolling minute and {chat.limits.globalRequestsPerDay} per UTC day.</p>
      <p>Large documents may need a short wait: the demo reserves an estimated {chat.limits.estimatedInputTokensPerMinute.toLocaleString("en-US")} input-token budget per rolling minute. This is an estimate, not an exact token count. Responses use up to {chat.limits.outputTokens.toLocaleString("en-US")} output tokens. Temporary request counters and hashed network identifiers are stored in Redis; users sharing a network share an allowance.</p>
      <p>DocChat reads PDFs directly. Answers and page references may be wrong; check the source. It remembers up to {chat.limits.historyMessages} recent messages. Removing a PDF clears the conversation too.</p>
      <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer">Google Gemini API terms <ArrowUpRight size={13} /></a>
      <button className="privacy-done" onClick={() => privacyDialog.current?.close()}>Got it</button>
    </dialog>
    <span className="sr-only">Model: {chat.model}</span>
  </div>;
}
