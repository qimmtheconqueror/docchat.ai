import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { productionProtectionConfigured } from "@/lib/config";
import { AppError } from "@/lib/errors";
import type { ResourceLimits } from "@/types/chat";

// Both gates run the same atomic program using Redis's clock. Request reservations
// protect parsing; estimated-token reservations happen after PDF validation.
// A token rejection keeps the request attempt charged. Neither gate is refunded.
export const RATE_LIMIT_SCRIPT = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local cutoff = now - 60000
local day = math.floor(now / 86400000)
local dayRetry = math.ceil(((day + 1) * 86400000 - now) / 1000)
local function waitFor(score) return math.max(1, math.ceil((tonumber(score) + 60000 - now) / 1000)) end
if ARGV[8] == 'tokens' then
  redis.call('ZREMRANGEBYSCORE', KEYS[5], '-inf', cutoff)
  local events = redis.call('ZRANGE', KEYS[5], 0, -1, 'WITHSCORES')
  local total = 0
  for i = 1, #events, 2 do total = total + tonumber(string.match(events[i], ':(%d+)$')) end
  local excess = total + tonumber(ARGV[6]) - tonumber(ARGV[5])
  if excess > 0 then
    for i = 1, #events, 2 do
      excess = excess - tonumber(string.match(events[i], ':(%d+)$'))
      if excess <= 0 then return {0, waitFor(events[i + 1]), 3} end
    end
    return {0, 60, 3}
  end
  redis.call('ZADD', KEYS[5], now, ARGV[7] .. ':' .. ARGV[6])
  redis.call('EXPIRE', KEYS[5], 61)
  return {1, 0, 0}
end
local ipDay = KEYS[2] .. ':' .. day
local globalDay = KEYS[4] .. ':' .. day
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', cutoff)
redis.call('ZREMRANGEBYSCORE', KEYS[3], '-inf', cutoff)
local ipCount = redis.call('ZCARD', KEYS[1])
local globalCount = redis.call('ZCARD', KEYS[3])
local ipDaily = tonumber(redis.call('GET', ipDay) or '0')
local globalDaily = tonumber(redis.call('GET', globalDay) or '0')
if ipDaily >= tonumber(ARGV[2]) or globalDaily >= tonumber(ARGV[4]) then return {0, dayRetry, 2} end
local retry = 0
if ipCount >= tonumber(ARGV[1]) then
  local event = redis.call('ZRANGE', KEYS[1], ipCount - tonumber(ARGV[1]), ipCount - tonumber(ARGV[1]), 'WITHSCORES')
  retry = math.max(retry, waitFor(event[2]))
end
if globalCount >= tonumber(ARGV[3]) then
  local event = redis.call('ZRANGE', KEYS[3], globalCount - tonumber(ARGV[3]), globalCount - tonumber(ARGV[3]), 'WITHSCORES')
  retry = math.max(retry, waitFor(event[2]))
end
if retry > 0 then return {0, retry, 1} end
redis.call('ZADD', KEYS[1], now, ARGV[7])
redis.call('ZADD', KEYS[3], now, ARGV[7])
redis.call('EXPIRE', KEYS[1], 61)
redis.call('EXPIRE', KEYS[3], 61)
redis.call('INCR', ipDay)
redis.call('INCR', globalDay)
redis.call('EXPIRE', ipDay, dayRetry + 60)
redis.call('EXPIRE', globalDay, dayRetry + 60)
return {1, 0, 0}
`;

type QuotaKind = 1 | 2 | 3;
function quotaError(retry: number, kind: QuotaKind) {
  const message = kind === 2 ? "The daily demo allowance has been reached. Please come back after the UTC daily reset."
    : kind === 3 ? "The demo is handling large requests. Please wait a minute, or try a shorter conversation or smaller PDF."
    : "You've reached a demo rate limit. Please wait a minute before trying again.";
  return new AppError(429, kind === 3 ? "INPUT_BUDGET_BUSY" : "RATE_LIMITED", message, retry);
}

function validateTokenReservation(tokens: number, limits: ResourceLimits) {
  if (!Number.isSafeInteger(tokens) || tokens < 1 || tokens > limits.estimatedInputTokensPerMinute) {
    throw new AppError(413, "INPUT_BUDGET_TOO_LARGE", "This document and conversation exceed the demo's processing budget. Try a shorter conversation or smaller PDF.");
  }
}

interface Counter { count: number; reset: number }
export class DevelopmentLimiter {
  private minute = new Map<string, number[]>();
  private daily = new Map<string, Counter>();
  private tokens: { time: number; cost: number }[] = [];

  consume(identity: string, limits: ResourceLimits, now = Date.now()) {
    for (const [key, times] of this.minute) {
      const active = times.filter((time) => time > now - 60000);
      if (active.length) this.minute.set(key, active); else this.minute.delete(key);
    }
    for (const [key, counter] of this.daily) if (counter.reset <= now) this.daily.delete(key);
    const reset = (Math.floor(now / 86400000) + 1) * 86400000;
    const ipKey = `ip:${identity}`;
    const dayKeys = [ipKey, "global"];
    const dayLimits = [limits.requestsPerDay, limits.globalRequestsPerDay];
    if (dayKeys.some((key, index) => (this.daily.get(key)?.count ?? 0) >= dayLimits[index])) {
      throw quotaError(Math.max(1, Math.ceil((reset - now) / 1000)), 2);
    }
    const minuteKeys = [ipKey, "global"];
    const minuteLimits = [limits.requestsPerMinute, limits.globalRequestsPerMinute];
    let retry = 0;
    minuteKeys.forEach((key, index) => {
      const times = this.minute.get(key) ?? [];
      if (times.length >= minuteLimits[index]) retry = Math.max(retry, Math.ceil((times[times.length - minuteLimits[index]] + 60000 - now) / 1000));
    });
    if (retry) throw quotaError(retry, 1);
    if (this.minute.size + this.daily.size > 10000) throw new AppError(503, "LIMITER_BUSY", "The demo is busy. Please try again later.");
    minuteKeys.forEach((key) => this.minute.set(key, [...this.minute.get(key) ?? [], now]));
    dayKeys.forEach((key) => this.daily.set(key, { count: (this.daily.get(key)?.count ?? 0) + 1, reset }));
  }

  reserveTokens(cost: number, limits: ResourceLimits, now = Date.now()) {
    validateTokenReservation(cost, limits);
    this.tokens = this.tokens.filter((event) => event.time > now - 60000);
    let excess = this.tokens.reduce((sum, event) => sum + event.cost, cost) - limits.estimatedInputTokensPerMinute;
    if (excess > 0) {
      for (const event of this.tokens) {
        excess -= event.cost;
        if (excess <= 0) throw quotaError(Math.max(1, Math.ceil((event.time + 60000 - now) / 1000)), 3);
      }
    }
    this.tokens.push({ time: now, cost });
  }
}

const development = new DevelopmentLimiter();

export function clientIdentity(request: Request, production = process.env.NODE_ENV === "production") {
  const raw = production
    ? (process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : null)
    : request.headers.get("x-forwarded-for") || "127.0.0.1";
  const ip = raw?.split(",")[0]?.trim();
  if (!ip || !isIP(ip)) throw new AppError(503, "CLIENT_ID_UNAVAILABLE", "The demo is temporarily unavailable. Please try again later.");
  return createHmac("sha256", process.env.RATE_LIMIT_IP_SALT || "local-development-only").update(ip).digest("hex");
}

export async function consumeDistributedLimit(identity: string, limits: ResourceLimits, fetcher: typeof fetch = fetch, estimatedTokens?: number) {
  if (!productionProtectionConfigured()) throw new AppError(503, "PROTECTION_NOT_CONFIGURED", "Public chat is paused until abuse protection is configured.");
  if (estimatedTokens !== undefined) validateTokenReservation(estimatedTokens, limits);
  try {
    const response = await fetcher(process.env.UPSTASH_REDIS_REST_URL!, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN!}`, "Content-Type": "application/json" },
      body: JSON.stringify(["EVAL", RATE_LIMIT_SCRIPT, "5",
        `docchat:{quota-v2}:ip:${identity}:minute`, `docchat:{quota-v2}:ip:${identity}:day`,
        "docchat:{quota-v2}:global:minute", "docchat:{quota-v2}:global:day", "docchat:{quota-v2}:global:tokens",
        String(limits.requestsPerMinute), String(limits.requestsPerDay), String(limits.globalRequestsPerMinute), String(limits.globalRequestsPerDay),
        String(limits.estimatedInputTokensPerMinute), String(estimatedTokens ?? 0), randomUUID(), estimatedTokens === undefined ? "requests" : "tokens"]),
      cache: "no-store", signal: AbortSignal.timeout(5000), redirect: "error",
    });
    if (!response.ok) throw new Error("Rate limiter unavailable");
    const body: unknown = await response.json();
    if (!body || typeof body !== "object" || !("result" in body) || "error" in body ||
        !Array.isArray(body.result) || body.result.length !== 3 || ![0, 1].includes(body.result[0]) ||
        !Number.isInteger(body.result[1]) || body.result[1] < 0 || body.result[1] > 86400 ||
        (body.result[0] === 0 && (body.result[1] === 0 || ![1, 2, 3].includes(body.result[2]))) ||
        (body.result[0] === 1 && (body.result[1] !== 0 || body.result[2] !== 0))) {
      throw new Error("Invalid limiter response");
    }
    if (body.result[0] === 0) throw quotaError(body.result[1], body.result[2]);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(503, "PROTECTION_UNAVAILABLE", "The demo's abuse protection is unavailable. Please try again later.");
  }
}

export async function applyRateLimit(request: Request, limits: ResourceLimits) {
  if (process.env.NODE_ENV === "production" && !productionProtectionConfigured()) {
    throw new AppError(503, "PROTECTION_NOT_CONFIGURED", "Public chat is paused until abuse protection is configured.");
  }
  const identity = clientIdentity(request);
  if (process.env.NODE_ENV === "production") await consumeDistributedLimit(identity, limits);
  else development.consume(identity, limits);
}

export async function applyTokenBudget(request: Request, limits: ResourceLimits, estimatedTokens: number) {
  if (process.env.NODE_ENV === "production" && !productionProtectionConfigured()) {
    throw new AppError(503, "PROTECTION_NOT_CONFIGURED", "Public chat is paused until abuse protection is configured.");
  }
  const identity = clientIdentity(request);
  if (process.env.NODE_ENV === "production") await consumeDistributedLimit(identity, limits, fetch, estimatedTokens);
  else development.reserveTokens(estimatedTokens, limits);
}
