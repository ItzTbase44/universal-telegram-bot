// src/modules/forwarding/filters.ts
function parseList(value) {
  return value.split(",").map((item) => item.trim().toLowerCase()).filter((item) => item.length > 0);
}

// src/lib/forward-routes.ts
function parseCaptionMode(value) {
  const raw = String(value ?? "").toLowerCase();
  return raw === "custom" || raw === "strip" ? raw : "keep";
}
function toRoute(record) {
  return {
    id: String(record.id ?? ""),
    routeId: String(record.route_id ?? ""),
    name: String(record.name ?? ""),
    sourceChatId: Number(record.source_chat_id ?? 0),
    sourceChatType: String(record.source_chat_type ?? ""),
    destChatId: Number(record.dest_chat_id ?? 0),
    destChatType: String(record.dest_chat_type ?? ""),
    enabled: record.enabled !== false,
    captionMode: parseCaptionMode(record.caption_mode),
    captionTemplate: String(record.caption_template ?? ""),
    captionPrefix: String(record.caption_prefix ?? ""),
    captionSuffix: String(record.caption_suffix ?? ""),
    deliveryMode: String(record.delivery_mode ?? "").toLowerCase() === "forward" ? "forward" : "copy",
    blockLinks: record.block_links === true,
    blockForwarded: record.block_forwarded === true,
    deliveryLimit: Number(record.delivery_limit ?? 0) || 0,
    keywordsInclude: parseList(String(record.keywords_include ?? "")),
    keywordsExclude: parseList(String(record.keywords_exclude ?? "")),
    mediaTypes: parseList(String(record.media_types ?? "")),
    createdBy: Number(record.created_by ?? 0),
    configVersion: Number(record.config_version ?? 0)
  };
}
function makeRouteId(existing) {
  return `r${(existing + 1).toString(36)}`;
}
var ForwardRouteRepository = class {
  constructor(client) {
    this.client = client;
  }
  async all(limit = 100) {
    try {
      const page = await this.client.filter({}, { limit });
      return (page.items ?? []).map(toRoute).filter((route) => route.id.length > 0 && route.routeId.length > 0);
    } catch {
      return [];
    }
  }
  async forSource(chatId, limit = 20) {
    try {
      const page = await this.client.filter({ source_chat_id: chatId, enabled: true }, { limit });
      return (page.items ?? []).map(toRoute).filter((route) => route.id.length > 0);
    } catch {
      return [];
    }
  }
  async byRouteId(routeId) {
    try {
      const page = await this.client.filter({ route_id: routeId }, { limit: 1 });
      const rows = (page.items ?? []).map(toRoute).filter((route) => route.id.length > 0);
      return rows[0] ?? null;
    } catch {
      return null;
    }
  }
  async create(input) {
    try {
      const existing = await this.all(200);
      const clash = existing.find(
        (route) => route.sourceChatId === input.sourceChatId && route.destChatId === input.destChatId
      );
      if (clash) return clash;
      const routeId = makeRouteId(existing.length);
      await this.client.create({
        route_id: routeId,
        name: input.name,
        source_chat_id: input.sourceChatId,
        source_chat_type: input.sourceChatType,
        dest_chat_id: input.destChatId,
        dest_chat_type: input.destChatType,
        enabled: true,
        caption_mode: "keep",
        caption_template: "",
        keywords_include: "",
        keywords_exclude: "",
        media_types: "",
        created_by: input.by,
        created_at: (/* @__PURE__ */ new Date()).toISOString(),
        updated_by: input.by,
        updated_at: (/* @__PURE__ */ new Date()).toISOString(),
        config_version: 1
      });
      return this.byRouteId(routeId);
    } catch {
      return null;
    }
  }
  async patch(routeId, patch, by) {
    try {
      const route = await this.byRouteId(routeId);
      if (!route) return null;
      await this.client.update(route.id, {
        ...patch,
        updated_by: by,
        updated_at: (/* @__PURE__ */ new Date()).toISOString(),
        config_version: route.configVersion + 1
      });
      return this.byRouteId(routeId);
    } catch {
      return null;
    }
  }
  async remove(routeId) {
    try {
      const route = await this.byRouteId(routeId);
      if (!route) return false;
      await this.client.update(route.id, { enabled: false, updated_at: (/* @__PURE__ */ new Date()).toISOString() });
      return true;
    } catch {
      return false;
    }
  }
};
export {
  ForwardRouteRepository,
  makeRouteId,
  toRoute
};
