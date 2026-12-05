export type MessageRole = "user" | "assistant";

export interface ChatTurn {
  role: MessageRole;
  content: string;
}

export interface ChatMessage extends ChatTurn {
  id: string;
  state?: "streaming" | "complete" | "stopped" | "error";
  truncated?: boolean;
}

export interface DocumentMetadata {
  name: string;
  size: number;
  pages?: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string; retryAfter?: number };
}

export type ChatStreamEvent =
  | { type: "document"; pages: number }
  | { type: "delta"; text: string }
  | { type: "done"; truncated: boolean }
  | { type: "error"; message: string; retryAfter?: number };

export interface ResourceLimits {
  pdfBytes: number;
  pdfPages: number;
  messageChars: number;
  historyMessages: number;
  historyChars: number;
  outputTokens: number;
  requestsPerMinute: number;
  requestsPerDay: number;
  globalRequestsPerMinute: number;
  globalRequestsPerDay: number;
  estimatedInputTokensPerMinute: number;
  requestBytes: number;
}
