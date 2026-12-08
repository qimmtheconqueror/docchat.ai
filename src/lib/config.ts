import "server-only";
import { DEFAULT_LIMITS } from "@/lib/limits";
import type { ResourceLimits } from "@/types/chat";

// Settings can lower the public-demo ceilings, never silently raise them.
export function getLimits(): ResourceLimits {
  const entries = Object.entries(DEFAULT_LIMITS).map(([key, ceiling]) => {
    const envName = `LIMIT_${key.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}`;
    const value = process.env[envName];
    if (!value) return [key, ceiling];
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > ceiling) {
      throw new Error(`Invalid resource limit: ${envName}`);
    }
    return [key, parsed];
  });
  return Object.fromEntries(entries) as unknown as ResourceLimits;
}

export function getModel() {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
}

export function productionProtectionConfigured() {
  try {
    const url = new URL(process.env.UPSTASH_REDIS_REST_URL || "");
    return url.protocol === "https:" && url.hostname.endsWith(".upstash.io") &&
      !url.username && !url.password && url.pathname === "/" && !url.search &&
      !!process.env.UPSTASH_REDIS_REST_TOKEN?.trim() &&
      (process.env.RATE_LIMIT_IP_SALT?.length ?? 0) >= 32;
  } catch {
    return false;
  }
}
