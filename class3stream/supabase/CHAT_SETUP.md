# Teacher chat activation

The chat backend is deployed as the `cinema-chat` Supabase Edge Function. Student accounts created through the classroom registration form are assigned the `student` role automatically.

## Promote the teacher account

1. Have the teacher create their account through the classroom website. The registration form accepts a custom username; enter `Saleh1383` there to create the requested login name. If the field is empty, the normalized full name is used.
2. In Supabase SQL Editor, verify the exact account by username. Usernames are normalized to lowercase, so `Saleh1383` is stored as `saleh1383`:
   ```sql
   select id, username, display_name, role, auth_user_id
   from public.cinema_users
   order by created_at desc;
   ```
3. After confirming the intended teacher account, promote only that row:
   ```sql
   update public.cinema_users
   set role = 'admin'
   where username = 'saleh1383'
     and auth_user_id is not null;
   ```
4. Confirm exactly one row was updated. Sign out and sign back in on the teacher device so the app reloads the role.

Do not promote a student account or expose the service-role key. The role is read from the protected `cinema_users` row by the Edge Function; browser metadata is not trusted.

## Admin user list

The teacher-only member list is served by the protected `cinema-admin` Edge Function. It verifies the Supabase session and checks the `admin` role on the server before returning names, roles, registration dates and like totals.

## Security model

- All message writes, read receipts, thread listing and unread counts go through `cinema-chat` with JWT verification.
- Authenticated clients can only SELECT chat rows allowed by the RLS policy.
- Students can read only their own conversation; the teacher role can read all classroom conversations.
- Realtime publishes inserts from `cinema_chat_messages`; Postgres RLS filters rows per user.
- No chat history existed at migration time, so there was nothing to import from the old SQLite database.
