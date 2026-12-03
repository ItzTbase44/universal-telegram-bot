// src/modules/guard/mode.ts
var SECURITY_MODES = ["OFF", "DETECTION", "SHADOW", "SUPERVISED", "ENFORCEMENT"];
var DEFAULT_SECURITY_MODE = "DETECTION";
function parseSecurityMode(value) {
  const raw = String(value ?? "").trim().toUpperCase();
  return SECURITY_MODES.includes(raw) ? raw : DEFAULT_SECURITY_MODE;
}
function modeDescription(mode) {
  switch (mode) {
    case "OFF":
      return "no assessment, no recording";
    case "DETECTION":
      return "observes and records incidents, takes no action";
    case "SHADOW":
      return "records the action it would have taken, executes nothing";
    case "SUPERVISED":
      return "prepares actions and waits for an administrator";
    case "ENFORCEMENT":
      return "executes explicitly enabled policies through the action journal";
  }
}
function mayEnforce(mode) {
  return mode === "ENFORCEMENT";
}
var SecurityModeStore = class {
  constructor(client, sink) {
    this.client = client;
    this.sink = sink;
  }
  async get(chatId) {
    try {
      const page = await this.client.filter({ chat_id: chatId, action: "guard.mode" }, { limit: 5, sort: "-at" });
      const latest = (page?.items ?? [])[0];
      if (!latest) return DEFAULT_SECURITY_MODE;
      return parseSecurityMode(latest.detail);
    } catch {
      return DEFAULT_SECURITY_MODE;
    }
  }
  async set(chatId, mode, actorId) {
    try {
      await this.sink({
        kind: "module",
        actorId,
        chatId,
        action: "guard.mode",
        outcome: "allowed",
        detail: mode
      });
      return true;
    } catch {
      return false;
    }
  }
};
export {
  DEFAULT_SECURITY_MODE,
  SECURITY_MODES,
  SecurityModeStore,
  mayEnforce,
  modeDescription,
  parseSecurityMode
};
