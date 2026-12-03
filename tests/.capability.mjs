// src/modules/channels/capability.ts
function analyseAllowedUpdates(allowed) {
  if (!Array.isArray(allowed)) {
    return { known: false, channelPosts: false, editedChannelPosts: false };
  }
  const list = allowed.map((value) => String(value));
  return {
    known: true,
    channelPosts: list.includes("channel_post"),
    editedChannelPosts: list.includes("edited_channel_post")
  };
}
function postTypeOf(message) {
  if (Array.isArray(message.photo) && message.photo.length > 0) return "photo";
  if (message.video) return "video";
  if (message.document) return "document";
  if (message.audio) return "audio";
  if (message.voice) return "voice";
  if (typeof message.text === "string") return "text";
  return "other";
}
function hasCaption(message) {
  return typeof message.caption === "string" && message.caption.length > 0;
}
function textLengthOf(message) {
  const text = typeof message.text === "string" ? message.text : typeof message.caption === "string" ? message.caption : "";
  return text.length;
}
export {
  analyseAllowedUpdates,
  hasCaption,
  postTypeOf,
  textLengthOf
};
