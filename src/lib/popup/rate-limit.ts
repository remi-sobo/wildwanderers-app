import "server-only";
import { headers } from "next/headers";

// Best-effort in-memory IP limiter for the public pop-up pages, the same
// speed bump as the marketing forms. It does not span serverless instances;
// the database checks the rest. Each page keeps its own count.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 8;
const hits = new Map<string, number[]>();

export async function requestIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || h.get("x-real-ip") || "unknown";
}

export function rateLimited(scope: "sign" | "rsvp", ip: string): boolean {
  const key = `${scope}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > MAX_PER_WINDOW;
}
