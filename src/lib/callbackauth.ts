// Authorisation for an inline button press.
//
// Every check fails closed. A callback carries its own chat id, so a forged or reused
// button from another group must be refused before anything is read or written.

export interface CallbackAuthInput {
  /** Chat id embedded in the callback data. */
  callbackChatId: number | null;
  /** Chat the press actually arrived in. */
  currentChatId: number | null;
  actorId: number;
  ownerIds: number[];
  /** Telegram status of the actor, or null when it could not be read. */
  actorStatus: string | null;
  groupRegistered: boolean;
}

export interface CallbackAuthResult {
  allowed: boolean;
  reason: string;
}

export function authorizeCallback(input: CallbackAuthInput): CallbackAuthResult {
  if (input.callbackChatId === null || input.currentChatId === null) {
    return { allowed: false, reason: "callback has no chat context" };
  }
  if (input.callbackChatId !== input.currentChatId) {
    return { allowed: false, reason: "callback belongs to a different chat" };
  }
  if (input.actorStatus === null) {
    return { allowed: false, reason: "permissions could not be verified" };
  }
  if (!input.groupRegistered) {
    return { allowed: false, reason: "this group is not registered" };
  }
  if (input.ownerIds.includes(input.actorId)) {
    return { allowed: true, reason: "owner" };
  }
  if (input.actorStatus === "administrator" || input.actorStatus === "creator") {
    return { allowed: true, reason: "group administrator" };
  }
  return { allowed: false, reason: "only group administrators may change settings" };
}
