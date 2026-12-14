import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const allowedOrigins = new Set(["https://mrsixson.github.io","http://localhost:5173","http://127.0.0.1:5173"]);
const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://mrsixson.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
});
const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const authClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
function normalizeName(value: string): string {
  return value.normalize("NFKC").replace(/[يى]/g, "ی").replace(/ك/g, "ک").trim().replace(/\s+/g, " ").toLocaleLowerCase("fa");
}
async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function json(data: unknown, status: number, origin: string | null, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders(origin), "Content-Type": "application/json", ...extra } });
}
async function takeLimit(key: string, limit: number, seconds: number): Promise<boolean> {
  const { data, error } = await admin.rpc("consume_cinema_auth_attempt", { p_bucket_key: key, p_limit: limit, p_window_seconds: seconds });
  if (error) throw error;
  return Number(data) <= limit;
}
async function profileFor(userId: string) {
  const { data, error } = await admin.from("cinema_users").select("id, username, first_name, last_name, display_name, role").eq("auth_user_id", userId).single();
  if (error || !data) throw new Error("پروفایل حساب پیدا نشد.");
  return { id: Number(data.id), username: data.username, firstName: data.first_name, lastName: data.last_name, displayName: data.display_name, role: data.role };
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json({ error: "متد نامعتبر است." }, 405, origin);
  try {
    const body = await req.json();
    const action = String(body?.action ?? "");
    const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("cf-connecting-ip") || "unknown";
    const ipHash = await sha256(forwarded);
    if (action === "me") {
      const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
      if (!token) return json({ user: null }, 200, origin);
      const { data, error } = await authClient.auth.getUser(token);
      if (error || !data.user) return json({ user: null }, 200, origin);
      return json({ user: await profileFor(data.user.id) }, 200, origin);
    }
    const rawName = action === "register"
      ? (String(body.username ?? "").trim() || String(body.firstName ?? "") + " " + String(body.lastName ?? ""))
      : String(body.name ?? "");
    const normalized = normalizeName(rawName);
    if (!normalized || normalized.length > 85) return json({ error: "نام واردشده معتبر نیست." }, 400, origin);
    const nameHash = await sha256(normalized);
    const email = "u-" + nameHash + "@login.sinma3.invalid";
    if (action === "login") {
      const ipAllowed = await takeLimit("login:ip:" + ipHash, 30, 900);
      const pairAllowed = await takeLimit("login:pair:" + ipHash + ":" + nameHash, 5, 900);
      if (!ipAllowed || !pairAllowed) return json({ error: "تعداد تلاش‌های ورود بیش از حد مجاز است. ۱۵ دقیقه دیگر دوباره تلاش کنید." }, 429, origin, { "Retry-After": "900" });
      const password = String(body.password ?? "");
      if (!password || password.length > 128) return json({ error: "نام کاربری یا رمز عبور اشتباه است." }, 401, origin);
      const { data, error } = await authClient.auth.signInWithPassword({ email, password });
      if (error || !data.session || !data.user) return json({ error: "نام کاربری یا رمز عبور اشتباه است." }, 401, origin);
      await admin.from("cinema_auth_rate_limits").delete().in("bucket_key", ["login:ip:" + ipHash, "login:pair:" + ipHash + ":" + nameHash]);
      return json({ session: data.session, user: await profileFor(data.user.id) }, 200, origin);
    }
    if (action === "register") {
      const firstName = String(body.firstName ?? "").trim();
      const lastName = String(body.lastName ?? "").trim();
      const password = String(body.password ?? "");
      const confirmPassword = String(body.confirmPassword ?? "");
      const requestedUsername = String(body.username ?? "").trim();
      if (!firstName || !lastName || firstName.length > 40 || lastName.length > 40) return json({ error: "نام و نام خانوادگی الزامی است و باید حداکثر ۴۰ نویسه باشد." }, 400, origin);
      if (requestedUsername.length > 40) return json({ error: "نام کاربری باید حداکثر ۴۰ نویسه باشد." }, 400, origin);
      if (requestedUsername && !/^[\p{L}\p{N}._-]+$/u.test(requestedUsername)) {
        return json({ error: "نام کاربری فقط می‌تواند شامل حروف، عدد، نقطه، خط تیره و زیرخط باشد." }, 400, origin);
      }
      if (password.length < 8 || password.length > 128) return json({ error: "رمز عبور باید حداقل ۸ نویسه باشد." }, 400, origin);
      if (password !== confirmPassword) return json({ error: "رمز عبور و تکرار آن یکسان نیست." }, 400, origin);
      if (!await takeLimit("register:ip:" + ipHash, 5, 3600)) return json({ error: "تعداد ثبت‌نام از این اتصال بیش از حد مجاز است. یک ساعت دیگر تلاش کنید." }, 429, origin, { "Retry-After": "3600" });
      const { data: existing } = await admin.from("cinema_users").select("id").eq("username", normalized).maybeSingle();
      if (existing) return json({ error: "با این نام و نام خانوادگی قبلاً حساب ساخته شده است." }, 409, origin);
      const displayName = (firstName + " " + lastName).replace(/\s+/g, " ").trim();
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email, password, email_confirm: true,
        user_metadata: { first_name: firstName, last_name: lastName, display_name: displayName, username: normalized },
      });
      if (createError || !created.user) return json({ error: "ساخت حساب انجام نشد. ممکن است این نام قبلاً ثبت شده باشد." }, 409, origin);
      const { data: signedIn, error: signInError } = await authClient.auth.signInWithPassword({ email, password });
      if (signInError || !signedIn.session || !signedIn.user) return json({ error: "حساب ساخته شد، اما ورود خودکار انجام نشد. دوباره وارد شوید." }, 201, origin);
      return json({ session: signedIn.session, user: await profileFor(created.user.id) }, 201, origin);
    }
    return json({ error: "درخواست نامعتبر است." }, 400, origin);
  } catch (error) {
    console.error("cinema-auth error:", error);
    return json({ error: "خطای داخلی در سرویس احراز هویت رخ داد." }, 500, origin);
  }
});
