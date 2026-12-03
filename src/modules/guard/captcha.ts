// NEXUS GUARD — button captcha sessions.
//
// State machine only. It decides whether a member is verified, expired or out of attempts; the
// caller performs the restriction through the action journal.
export type CaptchaState = "pending" | "verified" | "expired" | "locked" | "overridden";

export interface CaptchaSession {
  userId: number;
  chatId: number;
  answer: string;
  attempts: number;
  maxAttempts: number;
  createdAt: number;
  expiresAt: number;
  state: CaptchaState;
}

export const DEFAULT_CAPTCHA_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_CAPTCHA_ATTEMPTS = 3;

export function createCaptchaSession(input: {
  userId: number;
  chatId: number;
  answer: string;
  now: number;
  ttlMs?: number;
  maxAttempts?: number;
}): CaptchaSession {
  const ttl = input.ttlMs ?? DEFAULT_CAPTCHA_TTL_MS;
  return {
    userId: input.userId,
    chatId: input.chatId,
    answer: input.answer,
    attempts: 0,
    maxAttempts: input.maxAttempts ?? DEFAULT_CAPTCHA_ATTEMPTS,
    createdAt: input.now,
    expiresAt: input.now + ttl,
    state: "pending",
  };
}

/** Pure: returns the next session, so the caller decides whether to persist or restrict. */
export function answerCaptcha(session: CaptchaSession, answer: string, now: number): CaptchaSession {
  if (session.state !== "pending") return session;
  if (now > session.expiresAt) return { ...session, state: "expired" };
  if (answer.trim() === session.answer) return { ...session, state: "verified" };
  const attempts = session.attempts + 1;
  return { ...session, attempts, state: attempts >= session.maxAttempts ? "locked" : "pending" };
}

/** An administrator can always release a member, and the override is recorded as its own state. */
export function overrideCaptcha(session: CaptchaSession): CaptchaSession {
  return { ...session, state: "overridden" };
}

export function isReleased(session: CaptchaSession): boolean {
  return session.state === "verified" || session.state === "overridden";
}
