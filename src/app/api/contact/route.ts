import { NextResponse } from 'next/server';
import { contactRequestSchema, contactSchema } from '@/lib/pricing/schema';
import { createIngestionSupabaseClient } from '@/lib/supabase/ingestion';
import { sendContactNotification } from '@/lib/email/resend';
import { getClientIp, getRateLimitHeaders, rateLimit } from '@/lib/security/rate-limit';
import { checkContactSpam } from '@/lib/security/spam';
import { getUserAgent, readJsonBody, RequestError } from '@/lib/security/request';
import { hashClientIp, securityEvent } from '@/lib/security/metadata';

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const limit = rateLimit({ key: `contact:${ip}`, limit: 5, windowMs: 10 * 60_000 });

  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Terlalu banyak pesan. Coba lagi beberapa menit lagi.' },
      { status: 429, headers: getRateLimitHeaders(limit) },
    );
  }

  try {
    const parsed = contactRequestSchema.safeParse(await readJsonBody(request, 16_384));
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Periksa kembali input form.', details: parsed.error.flatten().fieldErrors },
        { status: 400, headers: getRateLimitHeaders(limit) },
      );
    }
    const spamCheck = checkContactSpam(parsed.data);

    if (spamCheck.isSpam) {
      return NextResponse.json(
        { error: 'Pesan ditolak karena terdeteksi sebagai spam.' },
        { status: 400, headers: getRateLimitHeaders(limit) },
      );
    }

    const payload = contactSchema.parse(parsed.data);
    const supabase = createIngestionSupabaseClient();

    if (!supabase) {
      return NextResponse.json(
        { error: 'Layanan pesan belum tersedia. Coba lagi nanti.' },
        { status: 503, headers: getRateLimitHeaders(limit) },
      );
    }

    const { error } = await supabase.from('contacts').insert({
      ...payload,
      spam_score: spamCheck.score,
      spam_reasons: spamCheck.reasons,
      user_agent: getUserAgent(request),
      ip_hash: hashClientIp(ip),
    });

    if (error) {
      securityEvent('contact_storage_failed');
      return NextResponse.json({ error: 'Pesan belum dapat disimpan. Coba lagi nanti.' }, { status: 503, headers: getRateLimitHeaders(limit) });
    }

    try {
      const emailResult = await sendContactNotification(payload);
      if (!emailResult.ok) securityEvent('contact_notification_failed');
      else if (!emailResult.skipped) securityEvent('contact_notification_accepted');
    } catch {
      // The contact is already saved. Do not make visitors resubmit on a notification timeout.
      securityEvent('contact_notification_failed');
    }

    return NextResponse.json(
      {
        message: 'Pesan berhasil dikirim.',
      },
      { headers: getRateLimitHeaders(limit) },
    );
  } catch (error) {
    if (error instanceof RequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers: getRateLimitHeaders(limit) });
    }
    securityEvent('contact_request_failed');
    return NextResponse.json({ error: 'Layanan pesan belum tersedia. Coba lagi nanti.' }, { status: 503, headers: getRateLimitHeaders(limit) });
  }
}
