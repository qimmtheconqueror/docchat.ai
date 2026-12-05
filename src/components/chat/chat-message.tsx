"use client";

import { useState } from "react";
import { BookOpenText, Check, Copy, RotateCcw } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ChatMessage as Message } from "@/types/chat";

export function ChatMessage({ message, onRetry }: { message: Message; onRetry?: () => void }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const assistant = message.role === "assistant";
  async function copy() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true); setCopyError(false);
      setTimeout(() => setCopied(false), 1800);
    } catch { setCopyError(true); }
  }
  return <article className={`chat-message ${assistant ? "assistant-message" : "user-message"}`} aria-label={assistant ? "Assistant response" : "Your message"}>
    <div className="message-avatar">{assistant ? <BookOpenText size={17} /> : "Y"}</div>
    <div className="message-body">
      <div className="message-author">{assistant ? "DocChat" : "You"}{assistant && <span>AI</span>}</div>
      {!message.content && message.state === "streaming"
        ? <div className="thinking" role="status"><span /><span /><span /><span className="sr-only">Thinking</span></div>
        : assistant ? <div className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{
          a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
          // Remote Markdown images can leak document details through their URL.
          img: () => <span className="image-omitted">[External image omitted for privacy]</span>,
        }}>{message.content || (message.state === "stopped" ? "Response stopped." : "The response could not be completed.")}</ReactMarkdown>{message.state === "streaming" && <span className="stream-cursor" />}</div>
        : <p className="user-content">{message.content}</p>}
      {assistant && message.state !== "streaming" && <div className="message-actions">
        {message.content && <button onClick={copy} aria-label="Copy response" title="Copy response">{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? "Copied" : "Copy"}</button>}
        {onRetry && <button onClick={onRetry} aria-label="Regenerate response"><RotateCcw size={13} />{message.state === "stopped" ? "Try again" : "Regenerate"}</button>}
        {message.state === "stopped" && <span>Stopped</span>}
        {message.truncated && <span>Response limit reached · ask a follow-up</span>}
        {copyError && <span role="status">Copy unavailable. Select the text to copy.</span>}
      </div>}
    </div>
  </article>;
}
