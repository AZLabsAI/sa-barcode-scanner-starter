import { createHash, timingSafeEqual } from "node:crypto";

export function safeEqual(a: string | null, b: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return !!a && !!b && timingSafeEqual(digest(a), digest(b));
}

// Local backstop only. Use a shared atomic limiter across production instances.
export function budget(perMinute: number, perDay: number) {
  let minute = -1, day = -1, requests = 0, used = 0;
  return (cost = 1, now = Date.now()) => {
    const current = Math.floor(now / 60000);
    const today = Math.floor(current / 1440);
    if (minute !== current) { minute = current; requests = 0; }
    if (day !== today) { day = today; used = 0; }
    if (!Number.isSafeInteger(cost) || cost < 1 || requests >= perMinute || used + cost > perDay) return false;
    requests++;
    used += cost;
    return true;
  };
}

const attempts = budget(60, 3000);
const live = budget(10, 40);
export function authorize(password: string | null, cost = 1) {
  const secret = process.env.GROCERY_STARTER_PASSWORD?.trim();
  if (!secret || secret.length < 16 || secret === process.env.GROCERY_API_KEY?.trim()) return 503;
  if (!attempts()) return 429;
  if (!safeEqual(password, secret)) return 401;
  return live(cost) ? 200 : 429;
}

export function denied(status: number) {
  return { error: { code: "access_denied", message: status === 401 ? "Enter the starter password."
    : status === 429 ? "Local request budget exhausted." : "Live access is not configured." } };
}
