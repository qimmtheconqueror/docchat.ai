
import "server-only";
import { GoogleGenAI } from "@google/genai";
import { AppError } from "@/lib/errors";

let client: GoogleGenAI | undefined;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    throw new AppError(503, "NOT_CONFIGURED", "The AI service has not been configured yet. Please try again later.");
  }

  if (!client) {
    client = new GoogleGenAI({
      apiKey,
      vertexai: false,
      httpOptions: { timeout: 55000, retryOptions: { attempts: 1 } },
    });
  }

  return client;
}
