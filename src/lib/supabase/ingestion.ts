import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { boundedFetch } from './server';

// Only validated server routes may call this function. Never reuse this client for public reads.
export function createIngestionSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || key === process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || key.startsWith('sb_publishable_')) return null;
  return createClient(url, key, {
    global: { fetch: boundedFetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
