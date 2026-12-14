import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const origins = new Set(["https://mrsixson.github.io", "http://localhost:5173", "http://127.0.0.1:5173"]);
const headers = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && origins.has(origin) ? origin : "https://mrsixson.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
});
const admin = createClient(URL, SERVICE, { auth: { autoRefreshToken: false, persistSession: false } });
const authClient = createClient(URL, ANON, { auth: { autoRefreshToken: false, persistSession: false } });

type Profile = { id: number; username: string; first_name: string; last_name: string; display_name: string; role: "admin" | "student" };
type MessageRow = {
  id: string; student_id: number; sender_id: number; sender_name: string;
  sender_role: "admin" | "student"; body: string; created_at: string;
  read_by_admin: boolean; read_by_student: boolean;
};
function json(data: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers(origin), "Content-Type": "application/json" } });
}
function toMessage(row: MessageRow) {
  return {
    id: row.id, studentId: Number(row.student_id), senderId: Number(row.sender_id),
    senderName: row.sender_name, senderRole: row.sender_role, body: row.body, createdAt: row.created_at,
  };
}
async function getProfile(token: string): Promise<Profile | null> {
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return null;
  const { data, error } = await admin.from("cinema_users")
    .select("id, username, first_name, last_name, display_name, role")
    .eq("auth_user_id", authData.user.id).maybeSingle();
  if (error || !data) return null;
  return data as Profile;
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return json({ error: "متد نامعتبر است." }, 405, origin);

  try {
    const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "برای استفاده از گفتگو وارد حساب شوید." }, 401, origin);
    const profile = await getProfile(token);
    if (!profile) return json({ error: "حساب کاربری معتبر یا پروفایل کلاس پیدا نشد." }, 403, origin);

    const body = await req.json();
    const action = String(body?.action ?? "");
    const isAdmin = profile.role === "admin";

    if (action === "unread") {
      let query = admin.from("cinema_chat_messages").select("id", { count: "exact", head: true });
      query = isAdmin
        ? query.eq("sender_role", "student").eq("read_by_admin", false)
        : query.eq("student_id", profile.id).eq("sender_role", "admin").eq("read_by_student", false);
      const { count, error } = await query;
      if (error) throw error;
      return json({ unreadCount: count ?? 0 }, 200, origin);
    }

    if (action === "threads") {
      if (!isAdmin) return json({ error: "دسترسی معلم لازم است." }, 403, origin);
      const [{ data: students, error: studentsError }, { data: rows, error: rowsError }] = await Promise.all([
        admin.from("cinema_users").select("id, first_name, last_name, display_name, created_at").eq("role", "student").order("created_at", { ascending: false }),
        admin.from("cinema_chat_messages").select("student_id, body, created_at, sender_role, read_by_admin").order("created_at", { ascending: false }),
      ]);
      if (studentsError) throw studentsError;
      if (rowsError) throw rowsError;
      const latest = new Map<number, { body: string; created_at: string }>();
      const unread = new Map<number, number>();
      for (const row of rows ?? []) {
        const sid = Number(row.student_id);
        if (!latest.has(sid)) latest.set(sid, { body: row.body, created_at: row.created_at });
        if (row.sender_role === "student" && !row.read_by_admin) unread.set(sid, (unread.get(sid) ?? 0) + 1);
      }
      const threads = (students ?? []).map((s) => ({
        studentId: Number(s.id), firstName: s.first_name, lastName: s.last_name,
        displayName: s.display_name, lastMessage: latest.get(Number(s.id))?.body ?? null,
        lastMessageAt: latest.get(Number(s.id))?.created_at ?? null,
        unreadCount: unread.get(Number(s.id)) ?? 0,
      })).sort((a, b) => (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? ""));
      return json({ threads }, 200, origin);
    }

    if (action === "messages") {
      let studentId = profile.id;
      if (isAdmin) {
        studentId = Number(body.studentId);
        if (!Number.isSafeInteger(studentId) || studentId <= 0) return json({ error: "دانش‌آموز را انتخاب کنید." }, 400, origin);
        const { data: student, error } = await admin.from("cinema_users").select("id").eq("id", studentId).eq("role", "student").maybeSingle();
        if (error) throw error;
        if (!student) return json({ error: "دانش‌آموز پیدا نشد." }, 404, origin);
        await admin.from("cinema_chat_messages").update({ read_by_admin: true }).eq("student_id", studentId).eq("sender_role", "student");
      } else {
        await admin.from("cinema_chat_messages").update({ read_by_student: true }).eq("student_id", studentId).eq("sender_role", "admin");
      }
      const { data, error } = await admin.from("cinema_chat_messages").select("*")
        .eq("student_id", studentId)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      const newestFirst = data ?? [];
      return json({ messages: newestFirst.reverse().map((row) => toMessage(row as MessageRow)) }, 200, origin);
    }

    if (action === "read") {
      if (isAdmin) {
        const studentId = Number(body.studentId);
        if (!Number.isSafeInteger(studentId) || studentId <= 0) return json({ error: "شناسه دانش‌آموز نامعتبر است." }, 400, origin);
        const { error } = await admin.from("cinema_chat_messages").update({ read_by_admin: true }).eq("student_id", studentId).eq("sender_role", "student");
        if (error) throw error;
      } else {
        const { error } = await admin.from("cinema_chat_messages").update({ read_by_student: true }).eq("student_id", profile.id).eq("sender_role", "admin");
        if (error) throw error;
      }
      return json({ ok: true }, 200, origin);
    }

    if (action === "send") {
      const messageBody = typeof body.body === "string" ? body.body.trim() : "";
      if (!messageBody || messageBody.length > 1000) return json({ error: "پیام باید بین ۱ تا ۱۰۰۰ نویسه باشد." }, 400, origin);
      const { data: sendAttempts, error: limitError } = await admin.rpc("consume_cinema_auth_attempt", {
        p_bucket_key: `chat:send:${profile.id}`,
        p_limit: 30,
        p_window_seconds: 60,
      });
      if (limitError) throw limitError;
      if (Number(sendAttempts) > 30) return json({ error: "تعداد پیام‌ها بیش از حد مجاز است. یک دقیقه دیگر دوباره تلاش کنید." }, 429, origin);
      let studentId = profile.id;
      if (isAdmin) {
        studentId = Number(body.studentId);
        if (!Number.isSafeInteger(studentId) || studentId <= 0) return json({ error: "دانش‌آموز گیرنده را انتخاب کنید." }, 400, origin);
        const { data: student, error } = await admin.from("cinema_users").select("id").eq("id", studentId).eq("role", "student").maybeSingle();
        if (error) throw error;
        if (!student) return json({ error: "دانش‌آموز پیدا نشد." }, 404, origin);
      }
      const { data, error } = await admin.from("cinema_chat_messages").insert({
        id: crypto.randomUUID(), student_id: studentId, sender_id: profile.id,
        sender_name: profile.display_name, sender_role: profile.role, body: messageBody,
        read_by_admin: isAdmin, read_by_student: !isAdmin,
      }).select("*").single();
      if (error) throw error;
      return json({ message: toMessage(data as MessageRow) }, 201, origin);
    }

    return json({ error: "درخواست نامعتبر است." }, 400, origin);
  } catch (error) {
    console.error("cinema-chat error:", error);
    return json({ error: "در پردازش گفتگو خطایی رخ داد." }, 500, origin);
  }
});
