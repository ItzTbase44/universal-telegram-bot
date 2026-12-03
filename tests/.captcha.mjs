// src/modules/guard/captcha.ts
var DEFAULT_CAPTCHA_TTL_MS = 5 * 60 * 1e3;
var DEFAULT_CAPTCHA_ATTEMPTS = 3;
function createCaptchaSession(input) {
  const ttl = input.ttlMs ?? DEFAULT_CAPTCHA_TTL_MS;
  return {
    userId: input.userId,
    chatId: input.chatId,
    answer: input.answer,
    attempts: 0,
    maxAttempts: input.maxAttempts ?? DEFAULT_CAPTCHA_ATTEMPTS,
    createdAt: input.now,
    expiresAt: input.now + ttl,
    state: "pending"
  };
}
function answerCaptcha(session, answer, now) {
  if (session.state !== "pending") return session;
  if (now > session.expiresAt) return { ...session, state: "expired" };
  if (answer.trim() === session.answer) return { ...session, state: "verified" };
  const attempts = session.attempts + 1;
  return { ...session, attempts, state: attempts >= session.maxAttempts ? "locked" : "pending" };
}
function overrideCaptcha(session) {
  return { ...session, state: "overridden" };
}
function isReleased(session) {
  return session.state === "verified" || session.state === "overridden";
}
export {
  DEFAULT_CAPTCHA_ATTEMPTS,
  DEFAULT_CAPTCHA_TTL_MS,
  answerCaptcha,
  createCaptchaSession,
  isReleased,
  overrideCaptcha
};
