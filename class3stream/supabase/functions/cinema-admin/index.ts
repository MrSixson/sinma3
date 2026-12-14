import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const allowedOrigins = new Set([
  "https://mrsixson.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

const headers = (origin: string | null) => ({
  "Access-Control-Allow-Origin":
    origin && allowedOrigins.has(origin) ? origin : "https://mrsixson.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
});

const db = createClient(URL, SERVICE, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const auth = createClient(URL, ANON, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function reply(data: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers(origin), "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return reply({ error: "متد نامعتبر است." }, 405, origin);

  try {
    const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (!token) return reply({ error: "برای مشاهده فهرست دانش‌آموزان وارد حساب شوید." }, 401, origin);

    const body = await req.json().catch(() => ({}));
    if (String(body?.action ?? "") !== "users") {
      return reply({ error: "درخواست نامعتبر است." }, 400, origin);
    }

    const { data: authData, error: authError } = await auth.auth.getUser(token);
    if (authError || !authData.user) {
      return reply({ error: "نشست کاربری معتبر نیست. دوباره وارد شوید." }, 401, origin);
    }

    const { data: profile, error: profileError } = await db
      .from("cinema_users")
      .select("id, role")
      .eq("auth_user_id", authData.user.id)
      .maybeSingle();

    if (profileError) throw profileError;
    if (!profile || profile.role !== "admin") {
      return reply({ error: "فقط معلم اجازه مشاهده فهرست اعضا را دارد." }, 403, origin);
    }

    const [{ data: users, error: usersError }, { data: likes, error: likesError }] =
      await Promise.all([
        db.from("cinema_users")
          .select("id, first_name, last_name, display_name, role, created_at")
          .order("created_at", { ascending: false })
          .limit(500),
        db.from("cinema_video_likes").select("user_id").limit(10000),
      ]);

    if (usersError) throw usersError;
    if (likesError) throw likesError;

    const likesByUser = new Map<number, number>();
    for (const like of likes ?? []) {
      const id = Number(like.user_id);
      likesByUser.set(id, (likesByUser.get(id) ?? 0) + 1);
    }

    const result = (users ?? []).map((user) => ({
      id: Number(user.id),
      firstName: user.first_name,
      lastName: user.last_name,
      displayName: user.display_name,
      role: user.role,
      likesCount: likesByUser.get(Number(user.id)) ?? 0,
      createdAt: user.created_at,
    }));

    return reply({ users: result }, 200, origin);
  } catch (error) {
    console.error("cinema-admin error:", error);
    return reply({ error: "دریافت فهرست اعضا با خطا روبه‌رو شد." }, 500, origin);
  }
});
