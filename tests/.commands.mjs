// src/lib/commands.ts
var c = (name, scope, en, bn, ar) => ({ name, scope, description: { en, bn, ar } });
var COMMAND_REGISTRY = [
  // Private
  c("start", ["private"], "Launch NEXUS Super Bot", "NEXUS \u09B8\u09C1\u09AA\u09BE\u09B0 \u09AC\u099F \u099A\u09BE\u09B2\u09C1 \u0995\u09B0\u09C1\u09A8", "\u062A\u0634\u063A\u064A\u0644 \u0628\u0648\u062A \u0646\u0643\u0633\u0633"),
  c("menu", ["private"], "Open the main control center", "\u09AE\u09C2\u09B2 \u0995\u09A8\u09CD\u099F\u09CD\u09B0\u09CB\u09B2 \u09B8\u09C7\u09A8\u09CD\u099F\u09BE\u09B0 \u0996\u09C1\u09B2\u09C1\u09A8", "\u0641\u062A\u062D \u0645\u0631\u0643\u0632 \u0627\u0644\u062A\u062D\u0643\u0645"),
  c("help", ["private", "group"], "Help and available commands", "\u09B8\u09B9\u09BE\u09AF\u09BC\u09A4\u09BE \u0993 \u0995\u09AE\u09BE\u09A8\u09CD\u09A1 \u09A4\u09BE\u09B2\u09BF\u0995\u09BE", "\u0627\u0644\u0645\u0633\u0627\u0639\u062F\u0629 \u0648\u0627\u0644\u0623\u0648\u0627\u0645\u0631"),
  c("communities", ["private"], "My communities", "\u0986\u09AE\u09BE\u09B0 \u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF", "\u0645\u062C\u062A\u0645\u0639\u0627\u062A\u064A"),
  c("groups", ["private", "owner"], "Connected groups", "\u09B8\u0982\u09AF\u09C1\u0995\u09CD\u09A4 \u0997\u09CD\u09B0\u09C1\u09AA", "\u0627\u0644\u0645\u062C\u0645\u0648\u0639\u0627\u062A \u0627\u0644\u0645\u062A\u0635\u0644\u0629"),
  c("channels", ["private", "owner"], "Connected channels", "\u09B8\u0982\u09AF\u09C1\u0995\u09CD\u09A4 \u099A\u09CD\u09AF\u09BE\u09A8\u09C7\u09B2", "\u0627\u0644\u0642\u0646\u0648\u0627\u062A \u0627\u0644\u0645\u062A\u0635\u0644\u0629"),
  c("addchannel", ["private", "owner"], "Connect a channel", "\u099A\u09CD\u09AF\u09BE\u09A8\u09C7\u09B2 \u09B8\u0982\u09AF\u09C1\u0995\u09CD\u09A4 \u0995\u09B0\u09C1\u09A8", "\u0631\u0628\u0637 \u0642\u0646\u0627\u0629"),
  c("config", ["private", "groupAdmin"], "Community configuration", "\u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF \u0995\u09A8\u09AB\u09BF\u0997", "\u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u0645\u062C\u062A\u0645\u0639"),
  c("permissions", ["private", "groupAdmin"], "Permission Doctor", "\u09AA\u09BE\u09B0\u09AE\u09BF\u09B6\u09A8 \u09A1\u0995\u09CD\u099F\u09B0", "\u0637\u0628\u064A\u0628 \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0627\u062A"),
  c("ai", ["groupAdmin"], "AI assistant and proposals", "\u098F\u0986\u0987 \u09B8\u09B9\u09BE\u09AF\u09BC\u0995 \u0993 \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09BE\u09AC", "\u0627\u0644\u0645\u0633\u0627\u0639\u062F \u0627\u0644\u0630\u0643\u064A \u0648\u0627\u0644\u0645\u0642\u062A\u0631\u062D\u0627\u062A"),
  c("owners", ["owner"], "Permanent super owners", "\u09B8\u09CD\u09A5\u09BE\u09AF\u09BC\u09C0 \u09B8\u09C1\u09AA\u09BE\u09B0 \u09AE\u09BE\u09B2\u09BF\u0995", "\u0627\u0644\u0645\u0627\u0644\u0643\u0648\u0646 \u0627\u0644\u062F\u0627\u0626\u0645\u0648\u0646"),
  c("addowner", ["owner"], "Delegate a global owner", "\u0997\u09CD\u09B2\u09CB\u09AC\u09BE\u09B2 \u09AE\u09BE\u09B2\u09BF\u0995 \u09A8\u09BF\u09AF\u09BC\u09CB\u0997", "\u062A\u0641\u0648\u064A\u0636 \u0645\u0627\u0644\u0643 \u0639\u0627\u0645"),
  c("removeowner", ["owner"], "Revoke a delegated owner", "\u0997\u09CD\u09B2\u09CB\u09AC\u09BE\u09B2 \u09AE\u09BE\u09B2\u09BF\u0995 \u09AC\u09BE\u09A4\u09BF\u09B2", "\u0625\u0644\u063A\u0627\u0621 \u0645\u0627\u0644\u0643 \u0639\u0627\u0645"),
  c("premium", ["owner"], "Show your entitlements", "\u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09C1\u09AC\u09BF\u09A7\u09BE", "\u0627\u0645\u062A\u064A\u0627\u0632\u0627\u062A\u0643"),
  c("grantpremium", ["owner"], "Grant lifetime premium", "\u09B2\u09BE\u0987\u09AB\u099F\u09BE\u0987\u09AE \u09AA\u09CD\u09B0\u09BF\u09AE\u09BF\u09AF\u09BC\u09BE\u09AE \u09A6\u09BF\u09A8", "\u0645\u0646\u062D \u0628\u0631\u064A\u0645\u064A\u0648\u0645 \u062F\u0627\u0626\u0645"),
  c("revokepremium", ["owner"], "Revoke premium", "\u09AA\u09CD\u09B0\u09BF\u09AE\u09BF\u09AF\u09BC\u09BE\u09AE \u09AC\u09BE\u09A4\u09BF\u09B2", "\u0625\u0644\u063A\u0627\u0621 \u0628\u0631\u064A\u0645\u064A\u0648\u0645"),
  c("setrole", ["owner"], "Assign a platform role", "\u09AA\u09CD\u09B2\u09CD\u09AF\u09BE\u099F\u09AB\u09B0\u09CD\u09AE \u09AD\u09C2\u09AE\u09BF\u0995\u09BE \u09A6\u09BF\u09A8", "\u062A\u0639\u064A\u064A\u0646 \u062F\u0648\u0631 \u0627\u0644\u0645\u0646\u0635\u0629"),
  c("support", ["private"], "Support tickets", "\u09B8\u09B9\u09BE\u09AF\u09BC\u09A4\u09BE \u099F\u09BF\u0995\u09BF\u099F", "\u062A\u0630\u0627\u0643\u0631 \u0627\u0644\u062F\u0639\u0645"),
  c("vault", ["private"], "File vault", "\u09AB\u09BE\u0987\u09B2 \u09AD\u09B2\u09CD\u099F", "\u062E\u0632\u0646\u0629 \u0627\u0644\u0645\u0644\u0641\u0627\u062A"),
  c("tickets", ["owner"], "Support queue summary", "\u09B8\u09B9\u09BE\u09AF\u09BC\u09A4\u09BE \u09B8\u09BE\u09B0\u09BF", "\u0645\u0644\u062E\u0635 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u062F\u0639\u0645"),
  c("insight", ["owner"], "Evidence-based reports", "\u09AA\u09CD\u09B0\u09AE\u09BE\u09A3\u09AD\u09BF\u09A4\u09CD\u09A4\u09BF\u0995 \u09B0\u09BF\u09AA\u09CB\u09B0\u09CD\u099F", "\u062A\u0642\u0627\u0631\u064A\u0631 \u0645\u0628\u0646\u064A\u0629 \u0639\u0644\u0649 \u0627\u0644\u0623\u062F\u0644\u0629"),
  c("flow", ["groupAdmin"], "Event-driven automations", "\u0987\u09AD\u09C7\u09A8\u09CD\u099F-\u099A\u09BE\u09B2\u09BF\u09A4 \u0985\u099F\u09CB\u09AE\u09C7\u09B6\u09A8", "\u0623\u062A\u0645\u062A\u0629 \u0645\u062F\u0641\u0648\u0639\u0629 \u0628\u0627\u0644\u0623\u062D\u062F\u0627\u062B"),
  c("studio", ["owner"], "Compose and publish a post", "\u09AA\u09CB\u09B8\u09CD\u099F \u09B2\u09BF\u0996\u09C1\u09A8 \u0993 \u09AA\u09CD\u09B0\u0995\u09BE\u09B6 \u0995\u09B0\u09C1\u09A8", "\u0643\u062A\u0627\u0628\u0629 \u0645\u0646\u0634\u0648\u0631 \u0648\u0646\u0634\u0631\u0647"),
  c("roles", ["owner"], "Role matrix", "\u09B0\u09CB\u09B2 \u09AE\u09CD\u09AF\u09BE\u099F\u09CD\u09B0\u09BF\u0995\u09CD\u09B8", "\u0645\u0635\u0641\u0648\u0641\u0629 \u0627\u0644\u0623\u062F\u0648\u0627\u0631"),
  c("relay", ["groupAdmin", "owner"], "Auto forwarding control center", "\u0985\u099F\u09CB \u09AB\u09B0\u0993\u09AF\u09BC\u09BE\u09B0\u09CD\u09A1\u09BF\u0982 \u0995\u09C7\u09A8\u09CD\u09A6\u09CD\u09B0", "\u0645\u0631\u0643\u0632 \u0627\u0644\u062A\u062D\u0648\u064A\u0644 \u0627\u0644\u062A\u0644\u0642\u0627\u0626\u064A"),
  c("guard", ["groupAdmin"], "Security center", "\u09A8\u09BF\u09B0\u09BE\u09AA\u09A4\u09CD\u09A4\u09BE \u0995\u09C7\u09A8\u09CD\u09A6\u09CD\u09B0", "\u0645\u0631\u0643\u0632 \u0627\u0644\u0623\u0645\u0627\u0646"),
  c("gate", ["groupAdmin"], "Join requests and approval", "\u099C\u09AF\u09BC\u09C7\u09A8 \u09B0\u09BF\u0995\u09CB\u09AF\u09BC\u09C7\u09B8\u09CD\u099F \u0993 \u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09A8", "\u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0627\u0646\u0636\u0645\u0627\u0645 \u0648\u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629"),
  c("dna", ["private", "groupAdmin"], "Community DNA and history", "\u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF DNA \u0993 \u0987\u09A4\u09BF\u09B9\u09BE\u09B8", "\u0627\u0644\u062D\u0645\u0636 \u0627\u0644\u0631\u0642\u0645\u064A \u0648\u0627\u0644\u0633\u062C\u0644"),
  c("settings", ["private", "groupAdmin"], "Settings", "\u09B8\u09C7\u099F\u09BF\u0982\u09B8", "\u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A"),
  c("id", ["private"], "Show Telegram identifiers", "\u099F\u09C7\u09B2\u09BF\u0997\u09CD\u09B0\u09BE\u09AE \u0986\u0987\u09A1\u09BF \u09A6\u09C7\u0996\u09C1\u09A8", "\u0639\u0631\u0636 \u0627\u0644\u0645\u0639\u0631\u0651\u0641\u0627\u062A"),
  c("cancel", ["private"], "Cancel the current operation", "\u09AC\u09B0\u09CD\u09A4\u09AE\u09BE\u09A8 \u0995\u09BE\u099C \u09AC\u09BE\u09A4\u09BF\u09B2", "\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0639\u0645\u0644\u064A\u0629"),
  // Groups
  c("rules", ["group", "groupAdmin"], "Community rules", "\u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF \u09A8\u09BF\u09AF\u09BC\u09AE", "\u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u062C\u062A\u0645\u0639"),
  c("appeal", ["group"], "Appeal a moderation action", "\u09AE\u09A1\u09BE\u09B0\u09C7\u09B6\u09A8\u09C7\u09B0 \u09AC\u09BF\u09B0\u09C1\u09A6\u09CD\u09A7\u09C7 \u0986\u09AA\u09BF\u09B2", "\u0627\u0644\u0627\u0639\u062A\u0631\u0627\u0636 \u0639\u0644\u0649 \u0625\u062C\u0631\u0627\u0621"),
  c("register", ["groupAdmin"], "Register this community", "\u098F\u0987 \u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF \u09A8\u09BF\u09AC\u09A8\u09CD\u09A7\u09A8 \u0995\u09B0\u09C1\u09A8", "\u062A\u0633\u062C\u064A\u0644 \u0647\u0630\u0627 \u0627\u0644\u0645\u062C\u062A\u0645\u0639"),
  c("welcome", ["groupAdmin"], "Welcome settings", "\u09B8\u09CD\u09AC\u09BE\u0997\u09A4\u09AE \u09B8\u09C7\u099F\u09BF\u0982\u09B8", "\u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u062A\u0631\u062D\u064A\u0628"),
  c("goodbye", ["groupAdmin"], "Goodbye settings", "\u09AC\u09BF\u09A6\u09BE\u09AF\u09BC \u09B8\u09C7\u099F\u09BF\u0982\u09B8", "\u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u0648\u062F\u0627\u0639"),
  c("setrules", ["groupAdmin"], "Set the community rules", "\u09A8\u09BF\u09AF\u09BC\u09AE \u09A8\u09BF\u09B0\u09CD\u09A7\u09BE\u09B0\u09A3 \u0995\u09B0\u09C1\u09A8", "\u062A\u0639\u064A\u064A\u0646 \u0627\u0644\u0642\u0648\u0627\u0639\u062F"),
  c("setlang", ["groupAdmin"], "Community language", "\u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF\u09B0 \u09AD\u09BE\u09B7\u09BE", "\u0644\u063A\u0629 \u0627\u0644\u0645\u062C\u062A\u0645\u0639"),
  c("topics", ["groupAdmin"], "Forum topic manager", "\u09AB\u09CB\u09B0\u09BE\u09AE \u099F\u09AA\u09BF\u0995 \u09AE\u09CD\u09AF\u09BE\u09A8\u09C7\u099C\u09BE\u09B0", "\u0645\u062F\u064A\u0631 \u0645\u0648\u0627\u0636\u064A\u0639 \u0627\u0644\u0645\u0646\u062A\u062F\u0649"),
  c("templates", ["groupAdmin"], "Guided templates", "\u0997\u09BE\u0987\u09A1\u09C7\u09A1 \u099F\u09C7\u09AE\u09AA\u09CD\u09B2\u09C7\u099F", "\u0627\u0644\u0642\u0648\u0627\u0644\u0628 \u0627\u0644\u0645\u0648\u062C\u0651\u0647\u0629"),
  c("antispam", ["groupAdmin"], "Anti-spam settings", "\u0985\u09CD\u09AF\u09BE\u09A8\u09CD\u099F\u09BF-\u09B8\u09CD\u09AA\u09CD\u09AF\u09BE\u09AE \u09B8\u09C7\u099F\u09BF\u0982\u09B8", "\u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0645\u0643\u0627\u0641\u062D\u0629 \u0627\u0644\u0633\u0628\u0627\u0645"),
  c("filters", ["groupAdmin"], "Content filters", "\u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u09AB\u09BF\u09B2\u09CD\u099F\u09BE\u09B0", "\u0641\u0644\u0627\u062A\u0631 \u0627\u0644\u0645\u062D\u062A\u0648\u0649"),
  c("warnings", ["groupAdmin"], "Member warnings", "\u09B8\u09A6\u09B8\u09CD\u09AF \u09B8\u09A4\u09B0\u09CD\u0995\u09A4\u09BE", "\u062A\u062D\u0630\u064A\u0631\u0627\u062A \u0627\u0644\u0623\u0639\u0636\u0627\u0621"),
  c("moderation", ["groupAdmin"], "Moderation settings", "\u09AE\u09A1\u09BE\u09B0\u09C7\u09B6\u09A8 \u09B8\u09C7\u099F\u09BF\u0982\u09B8", "\u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u0625\u0634\u0631\u0627\u0641"),
  c("history", ["groupAdmin"], "Recent moderation history", "\u09B8\u09BE\u09AE\u09CD\u09AA\u09CD\u09B0\u09A4\u09BF\u0995 \u09AE\u09A1\u09BE\u09B0\u09C7\u09B6\u09A8", "\u0633\u062C\u0644 \u0627\u0644\u0625\u0634\u0631\u0627\u0641"),
  c("appeals", ["groupAdmin"], "Pending appeals", "\u0985\u09AA\u09C7\u0995\u09CD\u09B7\u09AE\u09BE\u09A3 \u0986\u09AA\u09BF\u09B2", "\u0627\u0644\u0627\u0639\u062A\u0631\u0627\u0636\u0627\u062A \u0627\u0644\u0645\u0639\u0644\u0651\u0642\u0629"),
  c("groupinfo", ["groupAdmin"], "Community information", "\u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF \u09A4\u09A5\u09CD\u09AF", "\u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0627\u0644\u0645\u062C\u062A\u0645\u0639"),
  c("admins", ["groupAdmin"], "Administrators", "\u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8\u0997\u09A3", "\u0627\u0644\u0645\u0634\u0631\u0641\u0648\u0646"),
  c("groupstats", ["groupAdmin"], "Community statistics", "\u0995\u09AE\u09BF\u0989\u09A8\u09BF\u099F\u09BF \u09AA\u09B0\u09BF\u09B8\u0982\u0996\u09CD\u09AF\u09BE\u09A8", "\u0625\u062D\u0635\u0627\u0621\u0627\u062A \u0627\u0644\u0645\u062C\u062A\u0645\u0639"),
  c("warn", ["groupAdmin"], "Warn a member", "\u09B8\u09A6\u09B8\u09CD\u09AF\u0995\u09C7 \u09B8\u09A4\u09B0\u09CD\u0995 \u0995\u09B0\u09C1\u09A8", "\u062A\u062D\u0630\u064A\u0631 \u0639\u0636\u0648"),
  c("unwarn", ["groupAdmin"], "Remove a warning", "\u09B8\u09A4\u09B0\u09CD\u0995\u09A4\u09BE \u09AA\u09CD\u09B0\u09A4\u09CD\u09AF\u09BE\u09B9\u09BE\u09B0", "\u0625\u0644\u063A\u0627\u0621 \u062A\u062D\u0630\u064A\u0631"),
  c("mute", ["groupAdmin"], "Mute a member", "\u09B8\u09A6\u09B8\u09CD\u09AF \u09AE\u09BF\u0989\u099F \u0995\u09B0\u09C1\u09A8", "\u0643\u062A\u0645 \u0639\u0636\u0648"),
  c("unmute", ["groupAdmin"], "Unmute a member", "\u09AE\u09BF\u0989\u099F \u09AA\u09CD\u09B0\u09A4\u09CD\u09AF\u09BE\u09B9\u09BE\u09B0", "\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0643\u062A\u0645"),
  c("kick", ["groupAdmin"], "Remove a member", "\u09B8\u09A6\u09B8\u09CD\u09AF \u0985\u09AA\u09B8\u09BE\u09B0\u09A3", "\u0625\u0632\u0627\u0644\u0629 \u0639\u0636\u0648"),
  c("ban", ["groupAdmin"], "Ban a member", "\u09B8\u09A6\u09B8\u09CD\u09AF \u09A8\u09BF\u09B7\u09BF\u09A6\u09CD\u09A7 \u0995\u09B0\u09C1\u09A8", "\u062D\u0638\u0631 \u0639\u0636\u0648"),
  c("unban", ["groupAdmin"], "Lift a ban", "\u09A8\u09BF\u09B7\u09C7\u09A7\u09BE\u099C\u09CD\u099E\u09BE \u09AA\u09CD\u09B0\u09A4\u09CD\u09AF\u09BE\u09B9\u09BE\u09B0", "\u0631\u0641\u0639 \u0627\u0644\u062D\u0638\u0631"),
  // Owner, private chats only
  c("admin", ["owner"], "Global Owner Console", "\u0997\u09CD\u09B2\u09CB\u09AC\u09BE\u09B2 \u0993\u09A8\u09BE\u09B0 \u0995\u09A8\u09B8\u09CB\u09B2", "\u0644\u0648\u062D\u0629 \u0627\u0644\u0645\u0627\u0644\u0643"),
  c("health", ["owner"], "System health", "\u09B8\u09BF\u09B8\u09CD\u099F\u09C7\u09AE \u09B8\u09CD\u09AC\u09BE\u09B8\u09CD\u09A5\u09CD\u09AF", "\u0635\u062D\u0629 \u0627\u0644\u0646\u0638\u0627\u0645"),
  c("status", ["owner"], "System status", "\u09B8\u09BF\u09B8\u09CD\u099F\u09C7\u09AE \u0985\u09AC\u09B8\u09CD\u09A5\u09BE", "\u062D\u0627\u0644\u0629 \u0627\u0644\u0646\u0638\u0627\u0645"),
  c("logs", ["owner"], "Audit history", "\u0985\u09A1\u09BF\u099F \u0987\u09A4\u09BF\u09B9\u09BE\u09B8", "\u0633\u062C\u0644 \u0627\u0644\u062A\u062F\u0642\u064A\u0642"),
  c("actions", ["owner"], "Action journal", "\u0985\u09CD\u09AF\u09BE\u0995\u09B6\u09A8 \u099C\u09BE\u09B0\u09CD\u09A8\u09BE\u09B2", "\u0633\u062C\u0644 \u0627\u0644\u0625\u062C\u0631\u0627\u0621\u0627\u062A"),
  c("sync", ["owner"], "Synchronize the command menu", "\u0995\u09AE\u09BE\u09A8\u09CD\u09A1 \u09AE\u09C7\u09A8\u09C1 \u09B8\u09BF\u0999\u09CD\u0995", "\u0645\u0632\u0627\u0645\u0646\u0629 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0623\u0648\u0627\u0645\u0631"),
  c("reliability", ["owner"], "Reliability center", "\u09B0\u09BF\u09B2\u09BE\u09AF\u09BC\u09BE\u09AC\u09BF\u09B2\u09BF\u099F\u09BF \u09B8\u09C7\u09A8\u09CD\u099F\u09BE\u09B0", "\u0645\u0631\u0643\u0632 \u0627\u0644\u0645\u0648\u062B\u0648\u0642\u064A\u0629"),
  c("panel", ["owner"], "Owner panel", "\u0993\u09A8\u09BE\u09B0 \u09AA\u09CD\u09AF\u09BE\u09A8\u09C7\u09B2", "\u0644\u0648\u062D\u0629 \u0627\u0644\u062A\u062D\u0643\u0645")
];
function commandsFor(scope) {
  return COMMAND_REGISTRY.filter((spec) => spec.scope.includes(scope));
}
function toTelegramCommands(scope, language) {
  return commandsFor(scope).slice(0, 100).map((spec) => ({
    command: spec.name,
    description: spec.description[language].slice(0, 256)
  }));
}
function syncTargets(ownerIds) {
  const targets = [];
  const languages = ["", "en", "bn", "ar"];
  const scopes = [
    { label: "default", scope: { type: "default" }, key: "default", kind: "private" },
    { label: "private", scope: { type: "all_private_chats" }, key: "all_private_chats", kind: "private" },
    { label: "groups", scope: { type: "all_group_chats" }, key: "all_group_chats", kind: "group" },
    {
      label: "group admins",
      scope: { type: "all_chat_administrators" },
      key: "all_chat_administrators",
      kind: "groupAdmin"
    }
  ];
  for (const entry of scopes) {
    for (const language of languages) {
      targets.push({ label: entry.label, scope: entry.scope, scopeKey: entry.key, language });
    }
  }
  for (const ownerId of ownerIds) {
    for (const language of languages) {
      targets.push({
        label: `owner ${ownerId}`,
        scope: { type: "chat", chat_id: ownerId },
        scopeKey: `chat:${ownerId}`,
        language
      });
    }
  }
  return targets;
}
function scopeKindFor(scopeKey) {
  if (scopeKey === "all_group_chats") return "group";
  if (scopeKey === "all_chat_administrators") return "groupAdmin";
  if (scopeKey.startsWith("chat:")) return "owner";
  return "private";
}
function languageFor(code) {
  return code === "bn" || code === "ar" ? code : "en";
}
function planHash(ownerIds) {
  const parts = [];
  for (const target of syncTargets(ownerIds)) {
    const kind = scopeKindFor(target.scopeKey);
    const list = toTelegramCommands(kind, languageFor(target.language));
    parts.push(`${target.scopeKey}|${target.language}|${list.map((x) => `${x.command}=${x.description}`).join(",")}`);
  }
  let hash = 5381;
  const text = parts.join("\n");
  for (let i = 0; i < text.length; i++) hash = (hash << 5) + hash + text.charCodeAt(i) >>> 0;
  return hash.toString(36);
}
async function applyCommandSync(api, ownerIds) {
  const results = [];
  for (const target of syncTargets(ownerIds)) {
    const kind = scopeKindFor(target.scopeKey);
    const commands = toTelegramCommands(kind, languageFor(target.language));
    const other = { scope: target.scope };
    if (target.language) other.language_code = target.language;
    try {
      await api.setMyCommands(commands, other);
      results.push({ target, ok: true, count: commands.length, error: null });
    } catch (error) {
      results.push({
        target,
        ok: false,
        count: commands.length,
        error: String(error instanceof Error ? error.message : error).slice(0, 120)
      });
    }
  }
  return results;
}
async function readBackCommands(api, ownerIds) {
  const out = [];
  for (const target of syncTargets(ownerIds)) {
    const other = { scope: target.scope };
    if (target.language) other.language_code = target.language;
    try {
      out.push({ target, commands: await api.getMyCommands(other), error: null });
    } catch (error) {
      out.push({
        target,
        commands: [],
        error: String(error instanceof Error ? error.message : error).slice(0, 120)
      });
    }
  }
  return out;
}
var RETIRED_COMMANDS = [
  "settings_old",
  "groupstats_old",
  "config_old",
  "panel_old"
];
function staleCommands(registered, scope) {
  const known = new Set(commandsFor(scope).map((spec) => spec.name));
  return registered.map((entry) => entry.command).filter((name) => !known.has(name));
}
export {
  COMMAND_REGISTRY,
  RETIRED_COMMANDS,
  applyCommandSync,
  commandsFor,
  languageFor,
  planHash,
  readBackCommands,
  scopeKindFor,
  staleCommands,
  syncTargets,
  toTelegramCommands
};
