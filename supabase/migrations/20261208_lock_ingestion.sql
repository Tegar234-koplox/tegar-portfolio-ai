-- Apply only after server-only ingestion credentials/code have been deployed and verified.
-- No data deletion. NOT VALID constraints preserve existing rows and check all new writes.
begin;

drop policy if exists "Anyone can insert contact messages" on public.contacts;
drop policy if exists "Anyone can insert chat logs" on public.chat_logs;
drop policy if exists "Anyone can insert page views" on public.page_views;
revoke insert on public.contacts, public.chat_logs, public.page_views from anon, authenticated;
grant insert on public.contacts, public.chat_logs, public.page_views to service_role;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.contacts'::regclass and conname = 'contacts_ingestion_bounds') then
    alter table public.contacts add constraint contacts_ingestion_bounds check (
      char_length(name) between 2 and 120 and char_length(email) between 3 and 180
      and char_length(subject) between 3 and 160 and char_length(message) between 10 and 3000
      and spam_score between 0 and 1000
      and coalesce(array_length(spam_reasons, 1), 0) <= 16
      and char_length(array_to_string(spam_reasons, ' ')) <= 2000
      and (user_agent is null or char_length(user_agent) <= 512)
      and (ip_hash is null or ip_hash ~ '^[a-f0-9]{64}$')
    ) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.chat_logs'::regclass and conname = 'chat_logs_ingestion_bounds') then
    alter table public.chat_logs add constraint chat_logs_ingestion_bounds check (
      char_length(user_message) between 3 and 2000 and char_length(ai_response) between 1 and 16000
      and coalesce(array_length(detected_features, 1), 0) <= 32
      and char_length(array_to_string(detected_features, ' ')) <= 2000
      and (project_type is null or char_length(project_type) <= 40)
      and (complexity_level is null or complexity_level in ('simple', 'medium', 'complex'))
      and (user_agent is null or char_length(user_agent) <= 512)
      and (ip_hash is null or ip_hash ~ '^[a-f0-9]{64}$')
    ) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.page_views'::regclass and conname = 'page_views_ingestion_bounds') then
    alter table public.page_views add constraint page_views_ingestion_bounds check (
      char_length(path) between 1 and 300 and left(path, 1) = '/'
      and (referrer is null or char_length(referrer) <= 700)
      and (session_id is null or char_length(session_id) between 8 and 120)
      and (screen is null or char_length(screen) <= 40)
      and (user_agent is null or char_length(user_agent) <= 512)
      and (ip_hash is null or ip_hash ~ '^[a-f0-9]{64}$')
    ) not valid;
  end if;
end $$;

commit;
