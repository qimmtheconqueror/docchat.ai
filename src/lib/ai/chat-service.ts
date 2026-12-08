import "server-only";
import { randomUUID } from "node:crypto";
import type { Content, GenerateContentResponse } from "@google/genai";
import { getGeminiClient } from "@/lib/ai/gemini";
import { SYSTEM_PROMPT } from "@/lib/ai/prompts";
import { getModel } from "@/lib/config";
import { AppError, publicError, upstreamStatus } from "@/lib/errors";
import { MAX_ASSISTANT_CHARS } from "@/lib/limits";
import type { ValidatedPdf } from "@/lib/validation/pdf";
import type { ChatStreamEvent, ChatTurn, ResourceLimits } from "@/types/chat";

export function buildContents(messages: ChatTurn[], pdf?: ValidatedPdf | null): Content[] {
  return messages.map((message, index) => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [
      ...(index === 0 && pdf ? [{ inlineData: { mimeType: "application/pdf", data: pdf.base64 } }] : []),
      { text: message.content },
    ],
  }));
}

export async function* visibleEvents(stream: AsyncIterable<GenerateContentResponse>): AsyncGenerator<ChatStreamEvent> {
  let length = 0;
  let truncated = false;
  for await (const chunk of stream) {
    const candidate = chunk.candidates?.[0];
    if (candidate?.finishReason === "CONTINUATION") {
      throw new AppError(502, "INCOMPLETE_RESPONSE", "Gemini could not complete the response. Please try again.");
    }
    if (chunk.promptFeedback?.blockReason ||
        (candidate?.finishReason && !["STOP", "MAX_TOKENS"].includes(candidate.finishReason))) {
      throw new AppError(400, "RESPONSE_BLOCKED", "Gemini could not answer this request safely. Try rephrasing your question.");
    }
    // Explicitly whitelist visible text; never forward provider metadata or thought parts.
    const text = (candidate?.content?.parts ?? [])
      .filter((part) => part.text && !part.thought)
      .map((part) => part.text).join("");
    if (text) {
      const remaining = MAX_ASSISTANT_CHARS - length;
      const delta = text.slice(0, remaining);
      length += delta.length;
      if (delta) yield { type: "delta", text: delta };
      if (text.length >= remaining) { truncated = true; break; }
    }
    if (candidate?.finishReason === "MAX_TOKENS") truncated = true;
  }
  if (!length) throw new AppError(502, "EMPTY_RESPONSE", "Gemini returned an empty response. Please try again.");
  yield { type: "done", truncated };
}

export async function openReply(messages: ChatTurn[], pdf: ValidatedPdf | null, limits: ResourceLimits, signal: AbortSignal) {
  const model = getModel();
  const requestId = randomUUID();
  const startedAt = performance.now();
  let streamStarted = false;
  let streamCompleted = false;
  let failureLogged = false;
  const logFailure = (error: unknown) => {
    failureLogged = true;
    const status = upstreamStatus(error);
    const deadline = signal.aborted && signal.reason instanceof Error && signal.reason.name === "TimeoutError";
    const cancelled = signal.aborted && !deadline;
    const safe = publicError(error);
    const timedOut = !cancelled && (deadline || safe.code === "TIMEOUT");
    // Allowlisted metadata only: SDK exception messages can contain private payloads.
    console.warn("gemini_provider_failure", {
      requestId,
      model: /^gemini-[a-z0-9.-]{1,80}$/.test(model) ? model : "unrecognized",
      upstreamStatus: status ?? null,
      category: cancelled ? "cancelled" : timedOut ? "timeout" : status === 429 ? "quota_exhausted" :
        error instanceof AppError ? "response_rejected" : "provider_unavailable",
      durationMs: Math.round(performance.now() - startedAt),
      timeoutSource: timedOut ? deadline ? "application_deadline" :
        status === 408 || status === 504 ? "upstream" : "sdk_or_transport" : null,
      streamStarted,
      streamCompleted,
    });
  };
  try {
    const stream = await getGeminiClient().models.generateContentStream({
      model,
      contents: buildContents(messages, pdf),
      config: {
        systemInstruction: SYSTEM_PROMPT,
        maxOutputTokens: limits.outputTokens,
        candidateCount: 1,
        abortSignal: signal,
        // SDK continuation can open extra requests independently of HTTP retries.
        automaticContinuation: false,
        thinkingConfig: { includeThoughts: false },
      },
    });
    streamStarted = true;
    return (async function* () {
      try {
        yield* visibleEvents(stream);
        streamCompleted = true;
      } catch (error) {
        logFailure(error);
        throw error;
      } finally {
        if (!streamCompleted && !failureLogged && signal.aborted) logFailure(signal.reason);
      }
    })();
  } catch (error) {
    logFailure(error);
    throw error;
  }
}
