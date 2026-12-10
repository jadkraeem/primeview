// PrimeView — تفعيل اشتراك مقهى جديد بكود التفعيل، أو حساب موظف بكود دعوة
// المقهى: الكود + اسم المقهى + الإيميل + كلمة السر.  الموظف (kind = 'staff'): الكود + الإيميل + كلمة السر.
// 1) نتحقق من الكود قبل أي شيء  2) ننشئ الحساب (مؤكَّد، بدون إيميل تأكيد)  3) نربطه بالمقهى ونفتح الاشتراك
// إذا فشلت الخطوة 3 نحذف الحساب اللي انعمل، حتى ما يبقى حساب بدون مقهى.
// المفتاح السري يأتي من بيئة Supabase تلقائياً ولا يُكتب في أي ملف.
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = ["https://jadkraeem.github.io", "http://127.0.0.1:8001"];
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

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = getServiceKey();
  if (!url || !serviceKey) return json({ error: "إعدادات السيرفر غير مكتملة." }, 500);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "بيانات الطلب غير صالحة." }, 400); }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const staff = body?.kind === "staff";
  const code = str(body?.code), cafeName = str(body?.cafe_name), email = str(body?.email).toLowerCase();
  const password = typeof body?.password === "string" ? body.password : "";

  if (!/^[0-9A-Fa-f-\s]{12,20}$/.test(code)) return json({ error: staff ? "رمز الموظف غير صالح أو مستخدم." : "رمز التفعيل غير صالح أو مستخدم." }, 400);
  if (!staff && (cafeName.length < 2 || cafeName.length > 80)) return json({ error: "اكتب اسم المقهى (من 2 إلى 80 حرفاً)." }, 400);
  if (!EMAIL_RE.test(email) || email.length > 254) return json({ error: "البريد الإلكتروني غير صالح." }, 400);
  if (password.length < 8 || password.length > 72) return json({ error: "يجب أن تتكون كلمة المرور من 8 إلى 72 حرفاً." }, 400);

  // 1) الكود أولاً: ما منعمل أي حساب بكود غلط
  const badCode = staff ? "رمز الموظف غير صالح أو مستخدم. اطلب رمزاً جديداً من صاحب المقهى." : "رمز التفعيل غير صالح أو مستخدم.";
  const { data: ok, error: okErr } = await admin.rpc(staff ? "staff_invite_ok" : "activation_code_ok", { p_code: code });
  if (okErr) return json({ error: "تعذّر التحقق من الرمز. حاول بعد قليل." }, 500);
  if (!ok) return json({ error: badCode }, 400);

  // 2) الحساب
  const { data: created, error: createErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (createErr || !created?.user) {
    const taken = /already|registered|exists/i.test(createErr?.message ?? "");
    return json({ error: taken ? "لهذا البريد الإلكتروني حساب مسبقاً. سجّل الدخول به وأدخل الرمز من هناك." : "تعذّر إنشاء الحساب." }, taken ? 409 : 500);
  }

  // 3) المقهى والاشتراك، أو ربط الموظف بمقهاه (الكود يُحرق هنا، مرة واحدة)
  const { data: claimed, error: claimErr } = staff
    ? await admin.rpc("staff_claim_service", { p_code: code, p_user: created.user.id })
    : await admin.rpc("claim_activation_service", { p_code: code, p_user: created.user.id, p_cafe_name: cafeName });
  if (claimErr) {
    await admin.auth.admin.deleteUser(created.user.id);
    return json({ error: claimErr.message || "تعذّر التفعيل." }, 400);
  }
  return json({ ok: true, cafe_id: claimed?.cafe_id });
});
