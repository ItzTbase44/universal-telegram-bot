// Welcome and goodbye templates. Pure: no IO, no clock, no network.
//
// Rendering is plain text. Both the template body and every substituted value are
// HTML-escaped before they are sent with parse_mode HTML, so an administrator cannot
// inject markup and a member's own display name cannot break the message.

import { escapeHtml } from "../../ui/guard";

export const TEMPLATE_VARIABLES = [
  "first_name", "last_name", "username", "user_id", "chat_title", "member_count",
] as const;

export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

/** Telegram allows 4096; a welcome has no business being that long. */
export const MAX_TEMPLATE_LENGTH = 1000;

export interface TemplateCheck {
  ok: boolean;
  unknown: string[];
  reason?: string;
}

export function checkTemplate(template: string): TemplateCheck {
  if (typeof template !== "string") return { ok: false, unknown: [], reason: "template is not text" };
  const trimmed = template.trim();
  if (trimmed.length === 0) return { ok: false, unknown: [], reason: "template is empty" };
  if (template.length > MAX_TEMPLATE_LENGTH) {
    return { ok: false, unknown: [], reason: `template is longer than ${MAX_TEMPLATE_LENGTH} characters` };
  }
  const unknown: string[] = [];
  for (const match of template.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
    const name = match[1] ?? "";
    if (!(TEMPLATE_VARIABLES as readonly string[]).includes(name) && !unknown.includes(name)) {
      unknown.push(name);
    }
  }
  if (unknown.length > 0) {
    return { ok: false, unknown, reason: `unknown variable: ${unknown.join(", ")}` };
  }
  return { ok: true, unknown: [] };
}

export interface RenderResult {
  ok: boolean;
  text: string;
  error?: string;
  /** True when a value was substituted because the member had no username. */
  fallback: boolean;
}

/**
 * Substitutes the allowed variables. A member without a username falls back to their
 * first name rather than rendering an empty mention. An empty first name falls back to
 * a neutral word, so a message is never "Welcome, ."
 */
export function renderTemplate(
  template: string,
  values: Partial<Record<TemplateVariable, string>>,
): RenderResult {
  const check = checkTemplate(template);
  if (!check.ok) {
    return { ok: false, text: "", error: check.reason, fallback: false };
  }

  const firstName = (values.first_name ?? "").trim() || "there";
  const username = (values.username ?? "").trim();
  const fallback = username.length === 0;

  const resolved: Record<TemplateVariable, string> = {
    first_name: firstName,
    last_name: (values.last_name ?? "").trim(),
    username: fallback ? firstName : username,
    user_id: (values.user_id ?? "").trim(),
    chat_title: (values.chat_title ?? "").trim() || "this group",
    member_count: (values.member_count ?? "").trim(),
  };

  // Single pass. Substituted values are never rescanned, so a member whose display name
  // contains "{chat_title}" cannot cause a second round of substitution.
  let text = escapeHtml(template).replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (whole, name: string) => {
    if (!(TEMPLATE_VARIABLES as readonly string[]).includes(name)) return whole;
    return escapeHtml(resolved[name as TemplateVariable]);
  });

  // A trailing empty line is common when last_name is absent.
  text = text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length === 0) {
    return { ok: false, text: "", error: "template rendered to nothing", fallback };
  }
  return { ok: true, text, fallback };
}

/** Short human sample used by the preview command, never sent to a real member. */
export const PREVIEW_VALUES: Record<TemplateVariable, string> = {
  first_name: "Rahim",
  last_name: "Ahmed",
  username: "rahim_example",
  user_id: "123456789",
  chat_title: "Example Group",
  member_count: "42",
};
