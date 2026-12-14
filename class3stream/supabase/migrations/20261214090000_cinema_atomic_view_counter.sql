create or replace function public.increment_cinema_video_view(p_video_id text)
returns bigint
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.cinema_videos
  set views_count = views_count + 1
  where id = p_video_id
  returning views_count;
$$;

revoke all on function public.increment_cinema_video_view(text) from public, anon, authenticated;
grant execute on function public.increment_cinema_video_view(text) to service_role;
