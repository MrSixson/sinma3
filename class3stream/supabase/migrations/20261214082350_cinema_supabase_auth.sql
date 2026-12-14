-- Supabase Auth integration for the classroom app.
-- Auth accounts are scoped to @login.sinma3.invalid so this shared Supabase
-- project does not affect unrelated Caspian services.

alter table public.cinema_users
  alter column password_hash drop not null;

alter table public.cinema_users
  add column if not exists auth_user_id uuid unique references auth.users(id) on delete cascade;

create table if not exists public.cinema_auth_rate_limits (
  bucket_key text primary key,
  attempts integer not null default 0,
  window_started_at timestamptz not null default now()
);
alter table public.cinema_auth_rate_limits enable row level security;
revoke all on public.cinema_auth_rate_limits from anon, authenticated;
grant all on public.cinema_auth_rate_limits to service_role;

create or replace function public.consume_cinema_auth_attempt(
  p_bucket_key text,
  p_limit integer,
  p_window_seconds integer
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_attempts integer;
begin
  insert into public.cinema_auth_rate_limits(bucket_key, attempts, window_started_at)
  values (p_bucket_key, 1, now())
  on conflict (bucket_key) do update
  set attempts = case
        when public.cinema_auth_rate_limits.window_started_at <= now() - make_interval(secs => p_window_seconds) then 1
        else public.cinema_auth_rate_limits.attempts + 1
      end,
      window_started_at = case
        when public.cinema_auth_rate_limits.window_started_at <= now() - make_interval(secs => p_window_seconds) then now()
        else public.cinema_auth_rate_limits.window_started_at
      end
  returning attempts into v_attempts;
  return v_attempts;
end;
$$;
revoke all on function public.consume_cinema_auth_attempt(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_cinema_auth_attempt(text, integer, integer) to service_role;

create or replace function public.create_cinema_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_first text;
  v_last text;
  v_display text;
  v_username text;
begin
  if new.email is null or new.email not like '%@login.sinma3.invalid' then
    return new;
  end if;
  v_first := left(trim(coalesce(new.raw_user_meta_data ->> 'first_name', 'دانش‌آموز')), 40);
  v_last := left(trim(coalesce(new.raw_user_meta_data ->> 'last_name', '')), 40);
  v_display := left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', v_first || ' ' || v_last)), 85);
  v_username := left(trim(coalesce(new.raw_user_meta_data ->> 'username', v_display)), 85);
  if v_display = '' or v_username = '' then
    raise exception 'نام کاربری و نام نمایشی الزامی است';
  end if;
  insert into public.cinema_users
    (username, first_name, last_name, display_name, password_hash, role, auth_user_id)
  values (v_username, v_first, v_last, v_display, null, 'student', new.id);
  return new;
end;
$$;
revoke all on function public.create_cinema_profile_for_auth_user() from public, anon, authenticated;

drop trigger if exists on_cinema_auth_user_created on auth.users;
create trigger on_cinema_auth_user_created
after insert on auth.users
for each row execute function public.create_cinema_profile_for_auth_user();
