import { getGeminiClient } from "@/lib/ai/gemini";
import { estimateInputTokens } from "@/lib/ai/token-budget";
import { getLimits, getModel, productionProtectionConfigured } from "@/lib/config";
import { AppError, errorResponse } from "@/lib/errors";
import { applyRateLimit, applyTokenBudget } from "@/lib/rate-limit";
import { assertSameOrigin } from "@/lib/validation/chat";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  try {
    const configured = !!process.env.GEMINI_API_KEY?.trim();
    const protectedDeployment = process.env.NODE_ENV !== "production" || productionProtectionConfigured();
    return Response.json({
      status: configured && protectedDeployment ? "ready" : "unavailable",
      service: "docchat-ai",
      model: getModel(),
      configured,
      protection: process.env.NODE_ENV === "production" ? (protectedDeployment ? "distributed" : "not-configured") : "development",
      limits: getLimits(),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return errorResponse(new AppError(500, "CONFIGURATION_ERROR", "The service configuration needs attention."));
  }
}

export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development") {
    return errorResponse(new AppError(404, "NOT_FOUND", "Not found."));
  }
  try {
    assertSameOrigin(request);
    await applyRateLimit(request, getLimits());
    await applyTokenBudget(request, getLimits(), estimateInputTokens([{ role: "user", content: "Reply with exactly: API connection successful." }], 0, ""));
    const response = await getGeminiClient().models.generateContent({
      model: getModel(),
      contents: "Reply with exactly: API connection successful.",
      config: { maxOutputTokens: 64, automaticContinuation: false, abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]) },
    });
    if (!response.text) throw new AppError(502, "EMPTY_RESPONSE", "Gemini returned an empty response.");
    return Response.json({ status: "success", model: getModel(), response: response.text }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return errorResponse(error); }
}
