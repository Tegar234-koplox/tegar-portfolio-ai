export const MAX_CHAT_MESSAGES = 10;
export const MAX_USER_MESSAGE_CHARS = 2000;
export const MAX_ASSISTANT_MESSAGE_CHARS = 8000;
export const MAX_CONVERSATION_CHARS = 16000;

export function prepareChatHistory<T extends { role: 'user' | 'assistant'; content: string }>(messages: T[]): T[] {
  const recent = messages.slice(-MAX_CHAT_MESSAGES);
  let length = recent.reduce((total, message) => total + message.content.length, 0);
  while (recent.length > 1 && length > MAX_CONVERSATION_CHARS) length -= recent.shift()!.content.length;
  return recent;
}
