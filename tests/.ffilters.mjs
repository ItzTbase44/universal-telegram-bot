// src/modules/forwarding/filters.ts
function mediaTypeOf(message) {
  if (Array.isArray(message.photo) && message.photo.length > 0) return "photo";
  if (message.video) return "video";
  if (message.animation) return "animation";
  if (message.document) return "document";
  if (message.audio) return "audio";
  if (message.voice) return "voice";
  if (typeof message.text === "string") return "text";
  return "other";
}
function bodyOf(message) {
  if (typeof message.text === "string") return message.text;
  if (typeof message.caption === "string") return message.caption;
  return "";
}
function parseList(value) {
  return value.split(",").map((item) => item.trim().toLowerCase()).filter((item) => item.length > 0);
}
function evaluate(route, message) {
  if (!route.enabled) return { forward: false, reason: "route disabled", caption: null };
  const mediaType = mediaTypeOf(message);
  const allowed = route.mediaTypes.map((value) => value.toLowerCase());
  if (allowed.length > 0 && !allowed.includes(mediaType)) {
    return { forward: false, reason: `media type ${mediaType} not allowed`, caption: null };
  }
  const body = bodyOf(message).toLowerCase();
  for (const keyword of route.keywordsExclude) {
    if (keyword.length > 0 && body.includes(keyword.toLowerCase())) {
      return { forward: false, reason: "excluded keyword", caption: null };
    }
  }
  if (route.keywordsInclude.length > 0) {
    const hit = route.keywordsInclude.some((keyword) => body.includes(keyword.toLowerCase()));
    if (!hit) return { forward: false, reason: "no included keyword", caption: null };
  }
  if (route.captionMode === "strip") return { forward: true, reason: "ok", caption: null };
  if (route.captionMode === "custom") {
    return { forward: true, reason: "ok", caption: route.captionTemplate.length > 0 ? route.captionTemplate : null };
  }
  const original = typeof message.caption === "string" ? message.caption : null;
  return { forward: true, reason: "ok", caption: original };
}
export {
  bodyOf,
  evaluate,
  mediaTypeOf,
  parseList
};
