import "server-only";
import type { Content, GenerateContentResponse } from "@google/genai";
import { getGeminiClient } from "@/lib/ai/gemini";
import { SYSTEM_PROMPT } from "@/lib/ai/prompts";
import { getModel } from "@/lib/config";
import { AppError } from "@/lib/errors";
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
  const stream = await getGeminiClient().models.generateContentStream({
    model: getModel(),
    contents: buildContents(messages, pdf),
    config: {
      systemInstruction: SYSTEM_PROMPT,
      maxOutputTokens: limits.outputTokens,
      candidateCount: 1,
      abortSignal: signal,
      thinkingConfig: { includeThoughts: false },
    },
  });
  return visibleEvents(stream);
}
