let activeChatRequests = 0;
const MAX_ACTIVE_CHAT_REQUESTS = 4;

export function acquireChatSlot(): (() => void) | null {
  if (activeChatRequests >= MAX_ACTIVE_CHAT_REQUESTS) return null;
  activeChatRequests++;
  let released = false;
  return () => {
    if (!released) { activeChatRequests--; released = true; }
  };
}
