"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readChatStream } from "@/lib/chat-stream";
import { DEFAULT_LIMITS } from "@/lib/limits";
import type { ApiErrorBody, ChatMessage, ChatTurn, DocumentMetadata, ResourceLimits } from "@/types/chat";

interface ChatError { message: string; retryAfter?: number }

function recentHistory(messages: ChatMessage[], limits: ResourceLimits): ChatTurn[] {
  const recent = messages.filter((message) => message.content.trim()).map(({ role, content }) => ({ role, content }));
  let count = recent.reduce((sum, message) => sum + message.content.length, 0);
  while (recent.length > 1 && (recent.length > limits.historyMessages || count > limits.historyChars)) {
    count -= recent.shift()!.content.length;
  }
  if (recent[0]?.role === "assistant") recent.shift();
  return recent;
}

export function useChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [document, setDocument] = useState<DocumentMetadata | null>(null);
  const file = useRef<File | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<ChatError | null>(null);
  const [limits, setLimits] = useState(DEFAULT_LIMITS);
  const [model, setModel] = useState("Gemini");
  const [availability, setAvailability] = useState<"checking" | "ready" | "unavailable">("checking");
  const active = useRef<AbortController | null>(null);
  const run = useRef(0);
  const lastAttempt = useRef<ChatMessage[] | null>(null);

  const checkHealth = useCallback(async () => {
    try {
      const response = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error("Unavailable");
      const body = await response.json();
      setAvailability(body.status === "ready" ? "ready" : "unavailable");
      if (body.limits) setLimits(body.limits);
      if (typeof body.model === "string") setModel(body.model);
    } catch { setAvailability("unavailable"); }
  }, []);

  useEffect(() => {
    const task = window.setTimeout(() => { void checkHealth(); }, 0);
    return () => { window.clearTimeout(task); active.current?.abort(); };
  }, [checkHealth]);

  useEffect(() => {
    if (!error?.retryAfter) return;
    const timeout = window.setTimeout(() => {
      setError((previous) => previous ? { ...previous, retryAfter: undefined } : null);
    }, error.retryAfter * 1000);
    return () => window.clearTimeout(timeout);
  }, [error]);

  const stop = useCallback(() => { active.current?.abort(); }, []);

  const reset = useCallback(() => {
    run.current++;
    active.current?.abort();
    active.current = null;
    file.current = null;
    lastAttempt.current = null;
    setMessages([]);
    setDocument(null);
    setError(null);
    setIsStreaming(false);
  }, []);

  const attach = useCallback(async (candidate: File) => {
    if (active.current) return false;
    const currentRun = run.current;
    if (!/\.pdf$/i.test(candidate.name) || (candidate.type && candidate.type !== "application/pdf")) {
      setError({ message: "Choose a PDF file (.pdf)." }); return false;
    }
    if (!candidate.size || candidate.size > limits.pdfBytes) {
      setError({ message: `Choose a non-empty PDF under ${(limits.pdfBytes / 1024 / 1024).toFixed(1)} MiB.` }); return false;
    }
    const signature = new TextDecoder().decode(await candidate.slice(0, 5).arrayBuffer());
    if (active.current || run.current !== currentRun) return false;
    if (signature !== "%PDF-") { setError({ message: "This file does not appear to be a PDF." }); return false; }
    reset();
    file.current = candidate.type ? candidate : new File([candidate], candidate.name, { type: "application/pdf" });
    setDocument({ name: candidate.name, size: candidate.size });
    return true;
  }, [limits.pdfBytes, reset]);

  const generate = useCallback(async (history: ChatMessage[]) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const currentRun = ++run.current;
    const assistantId = crypto.randomUUID();
    let answer = "";
    let completed = false;
    lastAttempt.current = history;
    setError(null);
    setIsStreaming(true);
    setMessages([...history, { id: assistantId, role: "assistant", content: "", state: "streaming" }]);
    const update = (patch: Partial<ChatMessage>) => {
      if (run.current === currentRun) {
        setMessages((previous) => previous.map((message) => message.id === assistantId ? { ...message, ...patch } : message));
      }
    };
    try {
      const form = new FormData();
      form.set("messages", JSON.stringify(recentHistory(history, limits)));
      if (file.current) form.set("document", file.current);
      const response = await fetch("/api/chat", { method: "POST", body: form, signal: controller.signal });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as ApiErrorBody | null;
        const failure = new Error(body?.error?.message || (response.status === 413 ? "The upload is too large. Please use a smaller PDF." : "Your message could not be sent. Please try again."));
        throw Object.assign(failure, { retryAfter: body?.error?.retryAfter });
      }
      if (!response.body) throw new Error("Your browser could not read the response. Please retry.");
      for await (const event of readChatStream(response.body)) {
        if (run.current !== currentRun) break;
        if (event.type === "delta") { answer += event.text; update({ content: answer }); }
        if (event.type === "document") setDocument((previous) => previous ? { ...previous, pages: event.pages } : null);
        if (event.type === "error") throw Object.assign(new Error(event.message), { retryAfter: event.retryAfter });
        if (event.type === "done") { completed = true; update({ state: "complete", truncated: event.truncated }); }
      }
      if (!completed && !controller.signal.aborted) throw new Error("The connection was interrupted. Retry to generate the answer again.");
    } catch (failure) {
      if (run.current !== currentRun) return;
      if (controller.signal.aborted) update({ state: "stopped" });
      else {
        update({ state: "error" });
        setError({ message: failure instanceof Error ? failure.message : "A connection error occurred. Please try again.",
          retryAfter: failure && typeof failure === "object" && "retryAfter" in failure ? Number(failure.retryAfter) || undefined : undefined });
      }
    } finally {
      if (run.current === currentRun) {
        active.current = null;
        setIsStreaming(false);
        if (controller.signal.aborted && !completed) update({ state: "stopped" });
      }
    }
  }, [limits]);

  const send = useCallback((content: string) => {
    if (active.current || availability !== "ready" || !content.trim() || content.trim().length > limits.messageChars) return false;
    // A failed/empty turn must be retried before accepting a new question.
    if (messages.at(-1)?.role === "assistant" && !messages.at(-1)?.content.trim()) return false;
    void generate([...messages, { id: crypto.randomUUID(), role: "user", content: content.trim(), state: "complete" }]);
    return true;
  }, [availability, generate, limits.messageChars, messages]);

  const retry = useCallback(() => {
    if (lastAttempt.current && !active.current && availability === "ready") void generate(lastAttempt.current);
  }, [availability, generate]);

  return { messages, document, isStreaming, error, limits, model, availability,
    send, stop, reset, attach, retry, checkHealth,
    canRetry: messages.at(-1)?.role === "assistant" && !isStreaming,
    needsRetry: messages.at(-1)?.role === "assistant" && !messages.at(-1)?.content.trim() && messages.at(-1)?.state !== "streaming",
    clearError: () => setError(null),
    reportError: (message: string) => setError({ message }),
  };
}
