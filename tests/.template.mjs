// src/ui/guard.ts
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// src/modules/welcome/template.ts
var TEMPLATE_VARIABLES = [
  "first_name",
  "last_name",
  "username",
  "user_id",
  "chat_title",
  "member_count"
];
var MAX_TEMPLATE_LENGTH = 1e3;
function checkTemplate(template) {
  if (typeof template !== "string") return { ok: false, unknown: [], reason: "template is not text" };
  const trimmed = template.trim();
  if (trimmed.length === 0) return { ok: false, unknown: [], reason: "template is empty" };
  if (template.length > MAX_TEMPLATE_LENGTH) {
    return { ok: false, unknown: [], reason: `template is longer than ${MAX_TEMPLATE_LENGTH} characters` };
  }
  const unknown = [];
  for (const match of template.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
    const name = match[1] ?? "";
    if (!TEMPLATE_VARIABLES.includes(name) && !unknown.includes(name)) {
      unknown.push(name);
    }
  }
  if (unknown.length > 0) {
    return { ok: false, unknown, reason: `unknown variable: ${unknown.join(", ")}` };
  }
  return { ok: true, unknown: [] };
}
function renderTemplate(template, values) {
  const check = checkTemplate(template);
  if (!check.ok) {
    return { ok: false, text: "", error: check.reason, fallback: false };
  }
  const firstName = (values.first_name ?? "").trim() || "there";
  const username = (values.username ?? "").trim();
  const fallback = username.length === 0;
  const resolved = {
    first_name: firstName,
    last_name: (values.last_name ?? "").trim(),
    username: fallback ? firstName : username,
    user_id: (values.user_id ?? "").trim(),
    chat_title: (values.chat_title ?? "").trim() || "this group",
    member_count: (values.member_count ?? "").trim()
  };
  let text = escapeHtml(template).replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (whole, name) => {
    if (!TEMPLATE_VARIABLES.includes(name)) return whole;
    return escapeHtml(resolved[name]);
  });
  text = text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length === 0) {
    return { ok: false, text: "", error: "template rendered to nothing", fallback };
  }
  return { ok: true, text, fallback };
}
var PREVIEW_VALUES = {
  first_name: "Rahim",
  last_name: "Ahmed",
  username: "rahim_example",
  user_id: "123456789",
  chat_title: "Example Group",
  member_count: "42"
};
export {
  MAX_TEMPLATE_LENGTH,
  PREVIEW_VALUES,
  TEMPLATE_VARIABLES,
  checkTemplate,
  renderTemplate
};
