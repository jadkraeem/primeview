// PrimeView — الدخول برمز PIN لعمّال المطبخ والصالة
// action = "login": رابط المقهى + الرمز ← رمز دخول لمرة واحدة (token_hash) يُستعمل في verifyOtp داخل المتصفح.
// action = "claim": من دخل برمز يسجّل بريده وكلمة مروره (حسابه نفسه، والصلاحيات لا تتغير).
// action = "set":   المالك فقط (من الـ JWT) يعيّن رمزاً لموظف في «الرواتب». إن احتاج الموظف حساباً
//                   ننشئ حساباً بلا بريد حقيقي ولا كلمة مرور معروفة، ونحذفه إذا فشل الربط.
// لا نلمس حسابات المالك والمدير والكاشير أبداً: هذا محصور في الدالة pin_provision.
// المفتاح السري يأتي من بيئة Supabase تلقائياً ولا يُكتب في أي ملف.
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = ["https://jadkraeem.github.io"];

function getServiceKey(): string | undefined {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    return keys.default ?? Object.values(keys)[0] as string | undefined;
  } catch {
    return undefined;
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") ?? "";
  const allowed = ALLOWED_ORIGINS.includes(origin);
  const headers: Record<string, string> = {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

  if (req.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers });
  if (req.method !== "POST") return json({ error: "الطريقة غير مسموحة." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = getServiceKey();
  if (!url || !serviceKey) return json({ error: "إعدادات الخادم غير مكتملة." }, 500);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "بيانات الطلب غير صالحة." }, 400); }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  // ---------- الدخول ----------
  if (body?.action === "login") {
    const slug = str(body.slug).toLowerCase(), pin = str(body.pin);
    if (!/^[a-z0-9-]{3,60}$/.test(slug)) return json({ error: "رابط المقهى غير صحيح. اطلب الرابط من صاحب المقهى." }, 400);
    if (!/^[0-9]{6}$/.test(pin)) return json({ error: "الرمز ٦ أرقام." }, 400);
    const ip = req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
    const { data, error } = await admin.rpc("pin_login", { p_slug: slug, p_pin: pin, p_ip: ip });
    if (error) return json({ error: "تعذّر التحقق من الرمز. حاول بعد قليل." }, 500);
    if (data?.error || !data?.email) return json({ error: data?.error ?? "الرمز غير صحيح." }, 401);
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email: data.email });
    const hash = link.data?.properties?.hashed_token;
    if (link.error || !hash) return json({ error: "تعذّر الدخول. حاول بعد قليل." }, 500);
    return json({ token_hash: hash, kind: data.kind });
  }

  // ---------- تعيين رمز (المالك) ----------
  if (body?.action === "set") {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: who } = jwt ? await admin.auth.getUser(jwt) : { data: null };
    const actor = who?.user?.id;
    if (!actor) return json({ error: "سجّل الدخول أولاً." }, 401);
    const cafe = str(body.cafe), kind = str(body.kind), pin = str(body.pin);
    const employee = Number(body.employee);
    if (!/^[0-9a-f-]{36}$/i.test(cafe) || !Number.isInteger(employee) || employee < 1) return json({ error: "بيانات الطلب غير صالحة." }, 400);
    const args = { p_actor: actor, p_cafe: cafe, p_employee: employee, p_kind: kind, p_pin: pin, p_new_user: null as string | null };

    let { data, error } = await admin.rpc("pin_provision", args);
    if (error) return json({ error: "تعذّر حفظ الرمز. حاول بعد قليل." }, 500);
    if (data?.need_user) {
      const email = `pin-${crypto.randomUUID()}@pin.primeview.app`;
      const password = crypto.randomUUID() + crypto.randomUUID();
      const created = await admin.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { name: data.name, pin_account: true },
      });
      const uid = created.data?.user?.id;
      if (created.error || !uid) return json({ error: "تعذّر إنشاء حساب الموظف." }, 500);
      ({ data, error } = await admin.rpc("pin_provision", { ...args, p_new_user: uid }));
      if (error || !data?.ok) {
        await admin.auth.admin.deleteUser(uid);
        return json({ error: data?.error ?? (error?.message?.includes("مستخدم") ? error.message : "تعذّر حفظ الرمز. حاول بعد قليل.") }, error ? 500 : 400);
      }
    }
    if (data?.error) return json({ error: data.error }, 400);
    return json({ ok: true });
  }

  // ---------- تسجيل البريد وكلمة المرور (من دخل برمز فقط) ----------
  // حساب الرمز مخفي ببريد داخلي؛ هنا يضع الموظف بريده وكلمة مروره ليدخل بهما أيضاً. صلاحياته لا تتغير
  // لأنها مربوطة بمعرّف الحساب نفسه في مشروعه (hall_staff أو cafe_members)، والرمز يبقى يعمل.
  if (body?.action === "claim") {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: who } = jwt ? await admin.auth.getUser(jwt) : { data: null };
    const user = who?.user;
    if (!user) return json({ error: "سجّل الدخول أولاً." }, 401);
    if (!user.email?.endsWith("@pin.primeview.app") || user.user_metadata?.pin_account !== true) {
      return json({ error: "حسابك مسجّل ببريد من قبل." }, 400);
    }
    const email = str(body.email).toLowerCase(), password = typeof body.password === "string" ? body.password : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.endsWith("@pin.primeview.app")) {
      return json({ error: "اكتب بريدك الإلكتروني بشكل صحيح." }, 400);
    }
    if (password.length < 8 || password.length > 72) return json({ error: "كلمة المرور من 8 إلى 72 حرفاً." }, 400);
    const { error } = await admin.auth.admin.updateUserById(user.id, { email, password, email_confirm: true });
    if (error) {
      const taken = /already|exists|registered|duplicate/i.test(error.message);
      return json({ error: taken ? "هذا البريد مستخدم لحساب آخر. استعمل بريداً غيره." : (/password|weak/i.test(error.message) ? "كلمة المرور ضعيفة. اختر كلمة أقوى." : "تعذّر حفظ الحساب. حاول بعد قليل.") }, 400);
    }
    return json({ ok: true });
  }
  return json({ error: "طلب غير معروف." }, 400);
});
