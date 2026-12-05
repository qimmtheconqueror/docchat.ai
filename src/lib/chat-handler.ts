import "server-only";
import { openReply } from "@/lib/ai/chat-service";
import { estimateInputTokens } from "@/lib/ai/token-budget";
import { getLimits } from "@/lib/config";
import { AppError, errorResponse, publicError } from "@/lib/errors";
import { applyRateLimit, applyTokenBudget } from "@/lib/rate-limit";
import { assertSameOrigin, readChatForm } from "@/lib/validation/chat";
import { validatePdf } from "@/lib/validation/pdf";
import type { ChatStreamEvent } from "@/types/chat";

// Inject provider and quota boundaries for integration tests without public test modes.
export function createChatHandler(dependencies = { openReply, applyRateLimit, applyTokenBudget, getLimits }) {
  return async function handleChat(request: Request) {
    const abort = new AbortController();
    const signal = AbortSignal.any([request.signal, abort.signal, AbortSignal.timeout(55000)]);
    try {
      assertSameOrigin(request);
      const limits = dependencies.getLimits();
      // Invalid uploads consume an attempt too, protecting PDF parsing resources.
      await dependencies.applyRateLimit(request, limits);
      const { messages, document } = await readChatForm(request, limits);
      const pdf = document ? await validatePdf(document, limits) : null;
      await dependencies.applyTokenBudget(request, limits, estimateInputTokens(messages, pdf?.pages));
      const events = await dependencies.openReply(messages, pdf, limits, signal);
      const encoder = new TextEncoder();
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const send = (event: ChatStreamEvent) => {
            if (!cancelled && !request.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
          };
          try {
            if (pdf) send({ type: "document", pages: pdf.pages });
            for await (const event of events) {
              if (signal.aborted) throw signal.reason;
              send(event);
            }
          } catch (error) {
            if (!cancelled && !request.signal.aborted) {
              const safe = publicError(error);
              send({ type: "error", message: safe.message, ...(safe.retryAfter ? { retryAfter: safe.retryAfter } : {}) });
            }
          } finally {
            if (!cancelled) controller.close();
            abort.abort();
          }
        },
        cancel() { cancelled = true; abort.abort(); },
      });
      return new Response(stream, {
        headers: {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-store, no-transform",
          "X-Accel-Buffering": "no",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (error) {
      abort.abort();
      if (error instanceof AppError) return errorResponse(error);
      if (error instanceof Error && error.message.startsWith("Invalid resource limit:")) {
        return errorResponse(new AppError(500, "CONFIGURATION_ERROR", "The service is temporarily unavailable."));
      }
      return errorResponse(error);
    }
  };
}
