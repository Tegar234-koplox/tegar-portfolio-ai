import { createHmac } from 'node:crypto';

export function hashClientIp(ip: string): string | null {
  const salt = process.env.ANALYTICS_SALT;
  // Skip optional metadata when a real secret is absent instead of hashing with a known default.
  if (ip === 'unknown' || !salt || salt.length < 32 || /change-this|local-dev/i.test(salt)) return null;
  return createHmac('sha256', salt).update(ip).digest('hex');
}

export function securityEvent(event: string) {
  // Callers pass fixed event names only. Never log provider errors, tokens or submitted content.
  console.warn(`[security] ${event}`);
}
