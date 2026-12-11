// PrimeView — تجربة مجانية لبرايم كاش يبدؤها الزائر بنفسه (صفحة ‎/primecash/trial)
// 1) نتأكد أن التجربة متاحة لهذا الرقم وهذه الشبكة  2) ننشئ الحساب ببريده وكلمة مروره  3) نجهّز النشاط وننبّه المدير.
// إذا فشلت الخطوة 3 نحذف الحساب الذي أُنشئ للتو، كي لا يبقى حساب بلا نشاط.
// المفتاح السري يأتي من بيئة Supabase تلقائياً ولا يُكتب في أي ملف.
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = ["https://jadkraeem.github.io"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  const url = Deno.env.get("SUPABASE_URL"), serviceKey = getServiceKey();
  if (!url || !serviceKey) return json({ error: "إعدادات الخادم غير مكتملة." }, 500);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "بيانات الطلب غير صالحة." }, 400); }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const name = str(body.name), phone = str(body.phone), business = str(body.business), kind = str(body.kind), email = str(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  if (str(body.website)) return json({ error: "تعذّر إنشاء الحساب." }, 400);   // حقل مخفي لا يملؤه إلا برنامج آلي
  if (name.length < 2 || name.length > 80) return json({ error: "اكتب اسمك." }, 400);
  if (business.length < 2 || business.length > 80) return json({ error: "اكتب اسم نشاطك." }, 400);
  if (!EMAIL_RE.test(email) || email.length > 254) return json({ error: "البريد الإلكتروني غير صالح." }, 400);
  if (password.length < 8 || password.length > 72) return json({ error: "يجب أن تتكون كلمة المرور من 8 إلى 72 حرفاً." }, 400);
  const ip = req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();

  const { data: no, error: checkErr } = await admin.rpc("trial_refuse", { p_phone: phone, p_ip: ip });
  if (checkErr) return json({ error: "تعذّر بدء التجربة. حاول بعد قليل." }, 500);
  if (no) return json({ error: no }, 400);

  const { data: created, error: createErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (createErr || !created?.user) {
    const taken = /already|registered|exists/i.test(createErr?.message ?? "");
    const weak = /weak|pwned|password/i.test(createErr?.message ?? "");
    return json({ error: taken ? "لهذا البريد حساب مسبقاً. سجّل الدخول به، أو استعمل بريداً آخر." : weak ? "كلمة المرور ضعيفة أو شائعة. اختر كلمة أقوى." : "تعذّر إنشاء الحساب. حاول مرة أخرى." }, taken ? 409 : 400);
  }
  const { data, error } = await admin.rpc("trial_self", { p_user: created.user.id, p_name: name, p_phone: phone, p_business: business, p_kind: kind, p_ip: ip });
  if (error) {
    await admin.auth.admin.deleteUser(created.user.id);
    return json({ error: /[؀-ۿ]/.test(error.message) ? error.message : "تعذّر تجهيز الحساب. حاول مرة أخرى." }, 400);
  }
  return json({ ok: true, ends_at: data.ends_at });
});
