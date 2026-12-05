import type { ApiErrorBody } from "@/types/chat";

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public retryAfter?: number,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function publicError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const status = typeof error === "object" && error !== null && "status" in error
    ? Number(error.status) : undefined;
  if (status === 429) {
    return new AppError(429, "PROVIDER_QUOTA", "Gemini's free quota is busy or exhausted. Please try again later.", 60);
  }
  if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)) {
    return new AppError(502, "TIMEOUT", "The response took too long. Please try again with a shorter question.");
  }
  return new AppError(502, "PROVIDER_UNAVAILABLE", "The AI service is unavailable right now. Please try again later.");
}

export function errorResponse(error: unknown) {
  const safe = publicError(error);
  const body: ApiErrorBody = {
    error: { code: safe.code, message: safe.message, ...(safe.retryAfter ? { retryAfter: safe.retryAfter } : {}) },
  };
  return Response.json(body, {
    status: safe.status,
    headers: {
      "Cache-Control": "no-store",
      ...(safe.retryAfter ? { "Retry-After": String(safe.retryAfter) } : {}),
    },
  });
}
