// What the current webhook actually delivers, and what a post looks like.
//
// Reading allowed_updates is safe and changes nothing. If channel_post is absent, channel
// post monitoring cannot work no matter what the source implements, and saying otherwise
// would be a false claim.

export interface ChannelCapability {
  /** False when the answer could not be read, so nothing is asserted. */
  known: boolean;
  channelPosts: boolean;
  editedChannelPosts: boolean;
}

export function analyseAllowedUpdates(allowed: unknown): ChannelCapability {
  if (!Array.isArray(allowed)) {
    // Telegram sends everything except a few admin-only types when the field is absent.
    return { known: false, channelPosts: false, editedChannelPosts: false };
  }
  const list = allowed.map((value) => String(value));
  return {
    known: true,
    channelPosts: list.includes("channel_post"),
    editedChannelPosts: list.includes("edited_channel_post"),
  };
}

export type PostType = "text" | "photo" | "video" | "document" | "audio" | "voice" | "other";

interface MessageLike {
  text?: string;
  caption?: string;
  photo?: unknown;
  video?: unknown;
  document?: unknown;
  audio?: unknown;
  voice?: unknown;
}

export function postTypeOf(message: MessageLike): PostType {
  if (Array.isArray(message.photo) && message.photo.length > 0) return "photo";
  if (message.video) return "video";
  if (message.document) return "document";
  if (message.audio) return "audio";
  if (message.voice) return "voice";
  if (typeof message.text === "string") return "text";
  return "other";
}

export function hasCaption(message: MessageLike): boolean {
  return typeof message.caption === "string" && message.caption.length > 0;
}

/** Length only. The body is never stored or logged. */
export function textLengthOf(message: MessageLike): number {
  const text = typeof message.text === "string" ? message.text : typeof message.caption === "string" ? message.caption : "";
  return text.length;
}
