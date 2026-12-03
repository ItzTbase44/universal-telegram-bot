// NEXUS GUARD foundations: raid assessment, shield decisions, captcha sessions, night window.
import { assessRaid, DEFAULT_RAID_THRESHOLDS } from "./.raid.mjs";
import { decideShield, shouldDeescalate, DEFAULT_SHIELD_THRESHOLDS } from "./.shield.mjs";
import { createCaptchaSession, answerCaptcha, overrideCaptcha, isReleased } from "./.captcha.mjs";
import { isNightNow, localHour, DEFAULT_NIGHT_WINDOW } from "./.nightmode.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; } else { fail++; console.log(`  FAIL ${n} ${d}`); } };
const NOW = Date.UTC(2026, 11, 3, 12, 0, 0);

console.log("anti-raid");
{
  check("no joins is quiet", assessRaid([], NOW).level === "none");
  check("a normal trickle is quiet", assessRaid([NOW - 60000, NOW - 30000], NOW).level === "none");
  const elevated = assessRaid(Array.from({ length: 8 }, (_, i) => NOW - i * 1000), NOW);
  check("eight joins in the window is elevated", elevated.level === "elevated", elevated.level);
  const critical = assessRaid(Array.from({ length: 15 }, (_, i) => NOW - i * 1000), NOW);
  check("fifteen joins is critical", critical.level === "critical", critical.level);
  check("old joins fall out of the window", assessRaid(Array.from({ length: 20 }, (_, i) => NOW - 600000 - i), NOW).level === "none");
  check("future timestamps are ignored", assessRaid([NOW + 5000], NOW).joinsInWindow === 0);
  check("rate is reported per minute", assessRaid(Array.from({ length: 8 }, (_, i) => NOW - i * 1000), NOW, { windowSeconds: 60, elevatedJoins: 8, criticalJoins: 15 }).perMinute === 8);
  check("thresholds are configurable", assessRaid(Array.from({ length: 4 }, (_, i) => NOW - i), NOW, { windowSeconds: 60, elevatedJoins: 4, criticalJoins: 9 }).level === "elevated");
}

console.log("smart shield");
{
  const quiet = assessRaid([], NOW);
  const normal = decideShield({ raid: quiet, spamHits: 0, floodHits: 0 });
  check("nothing observed is NORMAL", normal.mode === "NORMAL" && normal.actions.length === 0, normal.mode);
  const spam = decideShield({ raid: quiet, spamHits: 3, floodHits: 0 });
  check("spam escalates to ELEVATED", spam.mode === "ELEVATED", spam.mode);
  check("ELEVATED asks for verification and notifies", spam.actions.includes("require_verification") && spam.actions.includes("notify_owners"));
  const flood = decideShield({ raid: quiet, spamHits: 0, floodHits: 12 });
  check("heavy flood escalates to CRITICAL", flood.mode === "CRITICAL", flood.mode);
  check("CRITICAL actions are bounded", flood.actions.every((a) => ["notify_owners", "restrict_new_members", "slow_mode"].includes(a)), flood.actions.join(","));
  const raid = decideShield({ raid: assessRaid(Array.from({ length: 16 }, (_, i) => NOW - i * 1000), NOW), spamHits: 0, floodHits: 0 });
  check("a raid alone can reach CRITICAL", raid.mode === "CRITICAL", raid.mode);
  const suspicion = decideShield({ raid: quiet, spamHits: 0, floodHits: 0, aiSuspicion: 99 });
  check("ai suspicion alone never punishes", suspicion.mode === "NORMAL" && suspicion.actions.length === 0, suspicion.mode);
  check("ai suspicion is recorded for review", suspicion.reasons.some((r) => r.includes("review only")));
  const custom = decideShield({ raid: quiet, spamHits: 0, floodHits: 0 }, DEFAULT_SHIELD_THRESHOLDS, "CUSTOM");
  check("a custom level is honoured", custom.mode === "CUSTOM");
  check("de-escalation is allowed when evidence clears", shouldDeescalate("CRITICAL", normal) === true);
  check("escalation is not a de-escalation", shouldDeescalate("NORMAL", spam) === false);
  check("custom never auto-de-escalates", shouldDeescalate("CUSTOM", normal) === false);
}

console.log("captcha");
{
  let session = createCaptchaSession({ userId: 7, chatId: -100, answer: "42", now: NOW });
  check("a session starts pending", session.state === "pending" && session.attempts === 0);
  check("a correct answer verifies", answerCaptcha(session, "42", NOW + 1000).state === "verified");
  check("a wrong answer stays pending", answerCaptcha(session, "7", NOW + 1000).state === "pending");
  const once = answerCaptcha(session, "7", NOW + 1000);
  check("attempts are counted", once.attempts === 1);
  const twice = answerCaptcha(once, "7", NOW + 2000);
  const thrice = answerCaptcha(twice, "7", NOW + 3000);
  check("too many attempts lock the session", thrice.state === "locked", thrice.state);
  check("a locked session cannot be verified", answerCaptcha(thrice, "42", NOW + 4000).state === "locked");
  check("an expired session is expired", answerCaptcha(session, "42", NOW + 400000).state === "expired");
  const overridden = overrideCaptcha(thrice);
  check("an administrator can override a locked session", overridden.state === "overridden");
  check("an override releases the member", isReleased(overridden) === true);
  check("verified releases the member", isReleased(answerCaptcha(session, "42", NOW + 1)) === true);
  check("pending does not release", isReleased(session) === false);
}

console.log("night mode");
{
  check("a disabled window is never night", isNightNow(NOW, { ...DEFAULT_NIGHT_WINDOW, enabled: false }) === false);
  const riyadhMidnight = Date.UTC(2026, 11, 3, 21, 30, 0); // 00:30 in Asia/Riyadh
  check("the timezone is applied", localHour(riyadhMidnight, "Asia/Riyadh") === 0, String(localHour(riyadhMidnight, "Asia/Riyadh")));
  check("a midnight-crossing window is night at 00:30", isNightNow(riyadhMidnight, { enabled: true, startHour: 23, endHour: 6, timezone: "Asia/Riyadh" }) === true);
  check("the same window is not night at 12:00", isNightNow(Date.UTC(2026, 11, 3, 9, 0, 0), { enabled: true, startHour: 23, endHour: 6, timezone: "Asia/Riyadh" }) === false);
  check("a daytime window works too", isNightNow(Date.UTC(2026, 11, 3, 9, 0, 0), { enabled: true, startHour: 8, endHour: 17, timezone: "Asia/Riyadh" }) === true);
  check("an invalid timezone fails closed", isNightNow(NOW, { enabled: true, startHour: 0, endHour: 24, timezone: "Not/AZone" }) === false);
  check("an empty window is never night", isNightNow(NOW, { enabled: true, startHour: 12, endHour: 12, timezone: "Asia/Riyadh" }) === false);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
