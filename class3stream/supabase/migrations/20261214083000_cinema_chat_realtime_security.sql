-- Supabase-backed private teacher/student chat and Realtime publication.
alter table public.cinema_chat_messages add column if not exists sender_name text not null default '';
create index if not exists cinema_chat_unread_admin_idx on public.cinema_chat_messages (read_by_admin, created_at desc) where sender_role='student';
create index if not exists cinema_chat_unread_student_idx on public.cinema_chat_messages (student_id, read_by_student, created_at desc) where sender_role='admin';
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
create or replace function private.cinema_can_read_chat(p_student_id bigint)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select 1 from public.cinema_users cu where cu.auth_user_id=auth.uid() and (cu.role='admin' or cu.id=p_student_id));
$$;
revoke all on function private.cinema_can_read_chat(bigint) from public,anon;
grant execute on function private.cinema_can_read_chat(bigint) to authenticated;
alter table public.cinema_chat_messages enable row level security;
drop policy if exists "cinema chat participants can read own conversation" on public.cinema_chat_messages;
create policy "cinema chat participants can read own conversation" on public.cinema_chat_messages for select to authenticated using (private.cinema_can_read_chat(student_id));
revoke all on public.cinema_chat_messages from anon,authenticated;
grant select on public.cinema_chat_messages to authenticated;
grant all on public.cinema_chat_messages to service_role;
do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='cinema_chat_messages') then
  alter publication supabase_realtime add table public.cinema_chat_messages;
 end if;
end $$;
alter table public.cinema_chat_messages replica identity full;
