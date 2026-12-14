-- Add covering indexes for cinema foreign keys flagged by Supabase advisors.
create index if not exists cinema_chat_sender_idx
  on public.cinema_chat_messages(sender_id);

create index if not exists cinema_video_likes_user_idx
  on public.cinema_video_likes(user_id);

create index if not exists cinema_videos_created_by_idx
  on public.cinema_videos(created_by);
