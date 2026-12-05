// Forward route store. Separate entity from groups and channels: a route is its own
// object with its own identity, so one destination can carry many independent routes.

import { parseList } from "../modules/forwarding/filters";

export interface ForwardRoute {
  id: string;
  routeId: string;
  name: string;
  sourceChatId: number;
  sourceChatType: string;
  destChatId: number;
  destChatType: string;
  enabled: boolean;
  captionMode: "keep" | "custom" | "strip";
  captionTemplate: string;
  captionPrefix: string;
  captionSuffix: string;
  deliveryMode: "copy" | "forward";
  blockLinks: boolean;
  blockForwarded: boolean;
  deliveryLimit: number;
  keywordsInclude: string[];
  keywordsExclude: string[];
  mediaTypes: string[];
  createdBy: number;
  configVersion: number;
}

export interface RouteStoreClient {
  filter(
    query: Record<string, unknown>,
    options?: { limit?: number; sort?: string },
  ): Promise<{ items?: Array<Record<string, unknown>>; has_more?: boolean }>;
  create(data: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(id: string, data: Record<string, unknown>): Promise<unknown>;
}

function parseCaptionMode(value: unknown): "keep" | "custom" | "strip" {
  const raw = String(value ?? "").toLowerCase();
  return raw === "custom" || raw === "strip" ? raw : "keep";
}

export function toRoute(record: Record<string, unknown>): ForwardRoute {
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
    configVersion: Number(record.config_version ?? 0),
  };
}

/** Short, human-typeable, and stable once assigned. */
export function makeRouteId(existing: number): string {
  return `r${(existing + 1).toString(36)}`;
}

export class ForwardRouteRepository {
  constructor(private readonly client: RouteStoreClient) {}

  async all(limit = 100): Promise<ForwardRoute[]> {
    try {
      const page = await this.client.filter({}, { limit });
      return (page.items ?? []).map(toRoute).filter((route) => route.id.length > 0 && route.routeId.length > 0);
    } catch {
      return [];
    }
  }

  async forSource(chatId: number, limit = 20): Promise<ForwardRoute[]> {
    try {
      const page = await this.client.filter({ source_chat_id: chatId, enabled: true }, { limit });
      return (page.items ?? []).map(toRoute).filter((route) => route.id.length > 0);
    } catch {
      return [];
    }
  }

  async byRouteId(routeId: string): Promise<ForwardRoute | null> {
    try {
      const page = await this.client.filter({ route_id: routeId }, { limit: 1 });
      const rows = (page.items ?? []).map(toRoute).filter((route) => route.id.length > 0);
      return rows[0] ?? null;
    } catch {
      return null;
    }
  }

  async create(input: {
    sourceChatId: number; sourceChatType: string;
    destChatId: number; destChatType: string;
    name: string; by: number;
  }): Promise<ForwardRoute | null> {
    try {
      const existing = await this.all(200);
      // Same source to the same destination twice is a duplicate route.
      const clash = existing.find(
        (route) => route.sourceChatId === input.sourceChatId && route.destChatId === input.destChatId,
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
        created_at: new Date().toISOString(),
        updated_by: input.by,
        updated_at: new Date().toISOString(),
        config_version: 1,
      });
      return this.byRouteId(routeId);
    } catch {
      return null;
    }
  }

  async patch(routeId: string, patch: Record<string, unknown>, by: number): Promise<ForwardRoute | null> {
    try {
      const route = await this.byRouteId(routeId);
      if (!route) return null;
      await this.client.update(route.id, {
        ...patch,
        updated_by: by,
        updated_at: new Date().toISOString(),
        config_version: route.configVersion + 1,
      });
      return this.byRouteId(routeId);
    } catch {
      return null;
    }
  }

  async remove(routeId: string): Promise<boolean> {
    try {
      const route = await this.byRouteId(routeId);
      if (!route) return false;
      await this.client.update(route.id, { enabled: false, updated_at: new Date().toISOString() });
      return true;
    } catch {
      return false;
    }
  }
}
