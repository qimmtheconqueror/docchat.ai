import "server-only";
import { SYSTEM_PROMPT } from "@/lib/ai/prompts";
import type { ChatTurn } from "@/types/chat";

// Deliberately conservative heuristics, NOT a tokenizer or a proven upper bound.
// Use UTF-8 bytes rather than English chars/4 so non-English text isn't discounted.
// 4096/page leaves margin above documented page-image costs; PDF/model processing
// can vary. No file text is extracted and no provider countTokens call is made.
export function estimateInputTokens(messages: ChatTurn[], pdfPages = 0, systemPrompt = SYSTEM_PROMPT) {
  const textBytes = Buffer.byteLength(systemPrompt, "utf8") +
    messages.reduce((total, message) => total + Buffer.byteLength(message.content, "utf8") + 32, 0);
  return 512 + textBytes + pdfPages * 4096;
}
