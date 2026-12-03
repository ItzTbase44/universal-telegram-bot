// src/lib/callbackauth.ts
function authorizeCallback(input) {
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
export {
  authorizeCallback
};
