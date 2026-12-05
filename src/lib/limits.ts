import type { ResourceLimits } from "@/types/chat";

export const DEFAULT_LIMITS: ResourceLimits = {
  pdfBytes: 2 * 1024 * 1024,
  pdfPages: 20,
  messageChars: 2000,
  historyMessages: 10,
  historyChars: 32000,
  outputTokens: 2048,
  requestsPerMinute: 3,
  requestsPerDay: 20,
  globalRequestsPerMinute: 10,
  globalRequestsPerDay: 100,
  estimatedInputTokensPerMinute: 200000,
  requestBytes: 3 * 1024 * 1024,
};

export const MAX_ASSISTANT_CHARS = 12000;
