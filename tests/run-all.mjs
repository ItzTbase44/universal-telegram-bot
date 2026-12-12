// Runs every suite. Each pure module is bundled first, then its tests run.
// Usage: node tests/run-all.mjs
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const MODULES = [
  ["ffilters", "src/modules/forwarding/filters.ts"],
  ["fplan", "src/modules/forwarding/plan.ts"],
  ["forward-routes", "src/lib/forward-routes.ts"],
  ["forward-events", "src/lib/forward-events.ts"],
  ["channelref", "src/lib/channelref.ts"],
  ["capability", "src/modules/channels/capability.ts"],
  ["channels", "src/lib/channels.ts"],
  ["channel-posts", "src/lib/channel-posts.ts"],
  ["i18n", "src/lib/i18n.ts"],
  ["groupstats", "src/lib/groupstats.ts"],
  ["adminroles", "src/lib/adminroles.ts"],
  ["callbackauth", "src/lib/callbackauth.ts"],
  ["template", "src/modules/welcome/template.ts"],
  ["plan", "src/modules/moderation/plan.ts"],
  ["duration", "src/modules/moderation/duration.ts"],
  ["executor", "src/modules/moderation/executor.ts"],
  ["urls", "src/modules/filters/urls.ts"],
  ["regex", "src/modules/filters/safe-regex.ts"],
  ["text", "src/modules/filters/text.ts"],
  ["engine", "src/modules/filters/engine.ts"],
  ["detectors", "src/modules/antispam/detectors.ts"],
  ["permissions", "src/lib/permissions.ts"],
  ["warnings", "src/lib/warnings.ts"],
  ["users", "src/lib/users.ts"],
  ["rbac", "src/lib/rbac.ts"],
  ["fixtures", "src/lib/fixtures.ts"],
  ["shield-store", "src/lib/shield-store.ts"],
  ["studio", "src/lib/studio.ts"],
  ["support", "src/lib/support.ts"],
  ["vault", "src/lib/vault.ts"],
  ["insight", "src/lib/insight.ts"],
  ["flow", "src/lib/flow.ts"],
  ["flow-command", "src/commands/flow.ts"],
  ["provider", "src/modules/ai/provider.ts"],
  ["bot", "src/bot.ts"],
  ["flow-events", "src/middleware/flow-events.ts"],
  ["nexusui", "src/ui/nexus.ts"],
  ["catalog", "src/commands/catalog.ts"],
  ["updates", "src/lib/updates.ts"],
  ["groups", "src/lib/groups.ts"],
  ["doctor", "src/lib/community-doctor.ts"],
  ["communities", "src/commands/communities.ts"],
  ["concurrency", "src/lib/concurrency.ts"],
  ["dna", "src/lib/dna.ts"],
  ["i18n", "src/lib/i18n.ts"],
  ["discovery", "src/features/discovery.ts"],
  ["journal", "src/lib/journal.ts"],
  ["community-access", "src/lib/community-access.ts"],
  ["clone", "src/lib/clone.ts"],
  ["superowners", "src/lib/superowners.ts"],
  ["registry", "src/features/registry.ts"],
  ["owners", "src/commands/owners.ts"],
  ["ai-provider", "src/modules/ai/provider.ts"],
  ["ai-intent", "src/modules/ai/intent.ts"],
  ["relay-rules", "src/lib/relay-rules.ts"],
  ["events", "src/lib/events.ts"],
  ["evidence", "src/modules/guard/evidence.ts"],
  ["mode", "src/modules/guard/mode.ts"],
  ["gate", "src/lib/gate.ts"],
  ["isolation", "src/lib/test-isolation.ts"],

  ["raid", "src/modules/guard/raid.ts"],
  ["shield", "src/modules/guard/shield.ts"],
  ["captcha", "src/modules/guard/captcha.ts"],
  ["nightmode", "src/modules/guard/nightmode.ts"],

  ["commands", "src/lib/commands.ts"],
  ["templates", "src/lib/templates.ts"],
  ["topics", "src/lib/topics.ts"],
  ["command-sync", "src/lib/command-sync.ts"],
];

const SUITES = [
  "tests/forward.test.mjs",
  "tests/relay.test.mjs",
  "tests/selfheal.test.mjs",
  "tests/rbac.test.mjs",
  "tests/fixtures.test.mjs",
  "tests/shield-studio.test.mjs",
  "tests/support-vault.test.mjs",
  "tests/insight-flow.test.mjs",
  "tests/engines.test.mjs",
  "tests/production-entry.test.mjs",
  "tests/invite-crypto.test.mjs",
  "tests/owner-premium.test.mjs",
  "tests/superowners.test.mjs",
  "tests/relay-advanced.test.mjs",
  "tests/provider.test.mjs",
  "tests/ai.test.mjs",
  "tests/channel.test.mjs",
  "tests/groupmanager.test.mjs",
  "tests/welcome.test.mjs",
  "tests/moderation.test.mjs",
  "tests/filters.test.mjs",
  "tests/antispam.test.mjs",
  "tests/permissions.test.mjs",
  "tests/warnings.test.mjs",
  "tests/nexus.test.mjs",
  "tests/updates.test.mjs",
  "tests/cache.test.mjs",
  "tests/config-identity.test.mjs",
  "tests/config-integrity.test.mjs",
  "tests/clone.test.mjs",
  "tests/guard.test.mjs",
  "tests/guard-integration.test.mjs",
  "tests/gate.test.mjs",
  "tests/events.test.mjs",
  "tests/community.test.mjs",
  "tests/concurrency.test.mjs",
  "tests/dna.test.mjs",
  "tests/discovery.test.mjs",
  "tests/journal.test.mjs",
  "tests/inventory.mjs",
];

for (const [name, source] of MODULES) {
  // The full bot bundle keeps grammy external so Node resolves the real package: bundling
  // grammy's node platform into ESM produces an unsupported dynamic require of "http".
  const extra = name === "bot" ? ["--external:grammy", "--external:grammy/web"] : [];
  execFileSync("npx", ["esbuild", source, "--bundle", "--format=esm", "--platform=node",
    `--outfile=tests/.${name}.mjs`, "--log-level=error", ...extra], { stdio: "inherit" });
}

let failed = 0;
let total = 0;
for (const suite of SUITES) {
  if (!existsSync(suite)) {
    console.log(`MISSING ${suite}`);
    failed += 1;
    continue;
  }
  try {
    const out = execFileSync("node", [suite], { encoding: "utf8" });
    const match = /(\d+) passed/.exec(out);
    const count = match ? Number(match[1]) : 0;
    total += count;
    console.log(`PASS ${suite} (${count})`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${suite}`);
    console.log(String(error.stdout ?? "").split("\n").filter((l) => l.includes("FAIL")).join("\n"));
  }
}

console.log(`\n${total} tests passed across ${SUITES.length} suites, ${failed} suite(s) failed`);
process.exit(failed === 0 ? 0 : 1);
