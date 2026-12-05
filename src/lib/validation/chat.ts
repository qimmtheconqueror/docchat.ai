import { AppError } from "@/lib/errors";
import { MAX_ASSISTANT_CHARS } from "@/lib/limits";
import type { ChatTurn, ResourceLimits } from "@/types/chat";

export function validateHistory(input: unknown, limits: ResourceLimits): ChatTurn[] {
  if (!Array.isArray(input) || !input.length || input.length > limits.historyMessages) {
    throw new AppError(400, "INVALID_HISTORY", `Send between 1 and ${limits.historyMessages} recent messages.`);
  }
  let total = 0;
  const turns = input.map((item, index): ChatTurn => {
    if (!item || typeof item !== "object" || Array.isArray(item) ||
        Object.keys(item).some((key) => !["role", "content"].includes(key)) ||
        item.role !== (index % 2 === 0 ? "user" : "assistant") || typeof item.content !== "string") {
      throw new AppError(400, "INVALID_HISTORY", "Conversation must alternate between user and assistant messages, starting with a user.");
    }
    const content = item.content.trim();
    const max = item.role === "user" ? limits.messageChars : MAX_ASSISTANT_CHARS;
    if (!content.length || content.length > max) {
      throw new AppError(400, "MESSAGE_LENGTH", `Messages must contain 1–${max.toLocaleString("en-US")} characters.`);
    }
    total += content.length;
    return { role: item.role, content };
  });
  if (turns.at(-1)?.role !== "user") throw new AppError(400, "INVALID_HISTORY", "The last message must be a user question.");
  if (total > limits.historyChars) throw new AppError(413, "HISTORY_TOO_LARGE", "This conversation is too long. Start a new conversation.");
  return turns;
}

export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new AppError(403, "ORIGIN_REJECTED", "Please send your message from the DocChat app.");
  }
}

export async function readChatForm(request: Request, limits: ResourceLimits) {
  const type = request.headers.get("content-type") || "";
  if (!type.toLowerCase().startsWith("multipart/form-data;")) {
    throw new AppError(400, "INVALID_CONTENT_TYPE", "Send messages and an optional PDF as multipart form data.");
  }
  const declaredSize = request.headers.get("content-length");
  if (declaredSize && (!/^\d+$/.test(declaredSize) || Number(declaredSize) > limits.requestBytes)) {
    throw new AppError(413, "REQUEST_TOO_LARGE", "The upload is too large. Use a PDF under 2 MiB and a shorter conversation.");
  }
  // Bound the actual stream too; Content-Length is optional and untrusted.
  const reader = request.body?.getReader();
  if (!reader) throw new AppError(400, "EMPTY_REQUEST", "Please enter a message.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limits.requestBytes) {
        await reader.cancel();
        throw new AppError(413, "REQUEST_TOO_LARGE", "The total request is too large. Start a new conversation or use a smaller PDF.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let form: FormData;
  try {
    form = await new Response(bytes, { headers: { "Content-Type": type } }).formData();
  } catch {
    throw new AppError(400, "INVALID_FORM", "The upload could not be read. Please attach your PDF again.");
  }
  if (Array.from(form.keys()).some((key) => !["messages", "document"].includes(key)) ||
      form.getAll("messages").length !== 1 || form.getAll("document").length > 1) {
    throw new AppError(400, "INVALID_FORM", "Send one conversation and at most one PDF.");
  }
  const raw = form.get("messages");
  if (typeof raw !== "string" || raw.length > limits.historyChars * 6 + 1024) {
    throw new AppError(400, "INVALID_HISTORY", "The conversation could not be read.");
  }
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new AppError(400, "INVALID_JSON", "The conversation could not be read."); }
  const messages = validateHistory(parsed, limits);
  const document = form.get("document");
  if (document !== null && !(document instanceof File)) {
    throw new AppError(400, "INVALID_PDF", "Please attach a PDF file.");
  }
  return { messages, document };
}
