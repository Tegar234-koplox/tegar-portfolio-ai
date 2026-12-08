import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createIngestionSupabaseClient } from '@/lib/supabase/ingestion';
import { getClientIp, getRateLimitHeaders, rateLimit } from '@/lib/security/rate-limit';
import { getUserAgent, readJsonBody, RequestError } from '@/lib/security/request';
import { hashClientIp, securityEvent } from '@/lib/security/metadata';

const analyticsPayloadSchema = z.object({
  path: z.string().min(1).max(300).regex(/^\/[^?#\u0000-\u001f]*$/),
  referrer: z.string().max(700).url().refine(value => /^https?:\/\//i.test(value)).nullable().optional(),
  sessionId: z.string().min(8).max(120).regex(/^[a-zA-Z0-9-]+$/).optional(),
  screen: z.string().max(40).optional(),
}).strict();

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const limit = rateLimit({ key: `analytics:${ip}`, limit: 60, windowMs: 60_000 });

  if (!limit.allowed) {
    return NextResponse.json({ error: 'Terlalu banyak request analytics.' }, { status: 429, headers: getRateLimitHeaders(limit) });
  }

  try {
    const parsed = analyticsPayloadSchema.safeParse(await readJsonBody(request, 4096));
    if (!parsed.success) return NextResponse.json({ error: 'Payload analytics tidak valid.' }, { status: 400, headers: getRateLimitHeaders(limit) });
    const payload = parsed.data;
    const supabase = createIngestionSupabaseClient();

    if (!supabase) return NextResponse.json({ error: 'Layanan analytics belum tersedia.' }, { status: 503, headers: getRateLimitHeaders(limit) });

    const { error } = await supabase.from('page_views').insert({
        path: payload.path,
        referrer: payload.referrer ?? null,
        session_id: payload.sessionId ?? null,
        screen: payload.screen ?? null,
        user_agent: getUserAgent(request),
        ip_hash: hashClientIp(ip),
    });
    if (error) {
      securityEvent('analytics_storage_failed');
      return NextResponse.json({ error: 'Layanan analytics belum tersedia.' }, { status: 503, headers: getRateLimitHeaders(limit) });
    }

    return NextResponse.json({ ok: true }, { headers: getRateLimitHeaders(limit) });
  } catch (error) {
    if (error instanceof RequestError) return NextResponse.json({ error: error.message }, { status: error.status, headers: getRateLimitHeaders(limit) });
    securityEvent('analytics_request_failed');
    return NextResponse.json({ error: 'Layanan analytics belum tersedia.' }, { status: 503, headers: getRateLimitHeaders(limit) });
  }
}
