// PrimeView — الحسابات التجريبية لبرايم كاش (للمدير فقط، من لوحة الإدارة)
// action = "create":   ينشئ حساباً ببريد وكلمة مرور مولّدين، ونشاطاً ينتهي بالمدة المطلوبة.
// action = "password": كلمة مرور جديدة لحساب تجريبي قائم (لا يعمل على الحسابات المدفوعة).
// الصلاحية: جلسة المدير نفسها تُمرَّر إلى pv_assert_admin، وهي تشترط رمز التحقق بخطوتين (aal2).
// كلمة المرور تُعاد مرة واحدة ولا تُحفظ. المفتاح السري يأتي من بيئة Supabase تلقائياً.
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
/** أحرف واضحة عند القراءة والكتابة (بلا 0 وo و1 وl) */
function random(len: number) {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(len)), (b) => abc[b % abc.length]).join("");
}
const newPassword = () => `${random(5)}-${random(5)}`;

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") ?? "";
  const allowed = ALLOWED_ORIGINS.includes(origin);
  const headers: Record<string, string> = {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers });
  if (req.method !== "POST") return json({ error: "الطريقة غير مسموحة." }, 405);

  const url = Deno.env.get("SUPABASE_URL"), serviceKey = getServiceKey();
  if (!url || !serviceKey) return json({ error: "إعدادات الخادم غير مكتملة." }, 500);
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "سجّل الدخول أولاً." }, 401);

  // الصلاحية أولاً، بجلسة الطالب نفسه
  const asUser = createClient(url, req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { error: denied } = await asUser.rpc("pv_assert_admin");
  if (denied) return json({ error: "هذه العملية لمدير PrimeView فقط. سجّل الدخول من جديد." }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "بيانات الطلب غير صالحة." }, 400); }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  if (body?.action === "create") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const minutes = Number(body.minutes);
    if (name.length < 2 || name.length > 80) return json({ error: "اكتب اسم الحساب (من 2 إلى 80 حرفاً)." }, 400);
    if (!Number.isInteger(minutes) || minutes < 10 || minutes > 129600) return json({ error: "المدة من 10 دقائق إلى 90 يوماً." }, 400);
    const email = `demo-${random(7)}@trial.primeview.app`, password = newPassword();
    const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { trial: true } });
    if (error || !created?.user) return json({ error: "تعذّر إنشاء الحساب. حاول مرة أخرى." }, 500);
    const { data, error: provErr } = await admin.rpc("trial_provision", {
      p_user: created.user.id, p_name: name, p_kind: String(body.kind ?? ""), p_modules: body.modules ?? {}, p_minutes: minutes, p_sample: body.sample === true,
    });
    if (provErr) {
      await admin.auth.admin.deleteUser(created.user.id);   // لا يبقى حساب بلا نشاط
      return json({ error: /[؀-ۿ]/.test(provErr.message) ? provErr.message : "تعذّر تجهيز الحساب." }, 400);
    }
    return json({ email, password, ends_at: data.ends_at, cafe_id: data.cafe_id, slug: data.slug });
  }

  if (body?.action === "password") {
    const cafe = typeof body.cafe === "string" ? body.cafe : "";
    if (!/^[0-9a-f-]{36}$/i.test(cafe)) return json({ error: "بيانات الطلب غير صالحة." }, 400);
    const { data: uid } = await admin.rpc("trial_owner", { p_cafe: cafe });
    if (!uid) return json({ error: "هذا ليس حساباً تجريبياً." }, 400);
    const password = newPassword();
    const { data, error } = await admin.auth.admin.updateUserById(uid, { password });
    if (error) return json({ error: "تعذّر تغيير كلمة المرور. حاول مرة أخرى." }, 500);
    return json({ email: data.user.email, password });
  }
  return json({ error: "طلب غير معروف." }, 400);
});
