// PrimeView — تعيين كلمة سر جديدة لمالك حساب عميل (من لوحة الإدارة فقط)
// 1) الصلاحية تُفحص بجلسة المدير نفسه: pv_cafe_owner ترفض أي شخص ليس مدير PrimeView بتحقق ثنائي (aal2).
// 2) بعدها فقط تُغيَّر كلمة السر بمفتاح الخادم. كلمة السر لا تُحفظ ولا تُسجَّل في أي مكان آخر.
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = ["https://jadkraeem.github.io"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
function getAnonKey(): string | undefined {
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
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
    "Cache-Control": "no-store",
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers });
  if (!allowed) return json({ error: "مصدر الطلب غير مسموح." }, 403);
  if (req.method !== "POST") return json({ error: "الطريقة غير مسموحة." }, 405);

  const url = Deno.env.get("SUPABASE_URL"), serviceKey = getServiceKey(), anonKey = getAnonKey();
  if (!url || !serviceKey || !anonKey) return json({ error: "إعدادات الخادم غير مكتملة." }, 500);
  const auth = req.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+/i.test(auth)) return json({ error: "سجّل الدخول من جديد." }, 401);

  let body: { cafe?: unknown; password?: unknown };
  try { body = await req.json(); } catch { return json({ error: "بيانات الطلب غير صالحة." }, 400); }
  const cafe = typeof body.cafe === "string" && UUID.test(body.cafe) ? body.cafe : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!cafe) return json({ error: "الحساب غير صالح." }, 400);
  if (password.length < 8 || password.length > 72) return json({ error: "كلمة السر من 8 إلى 72 حرفاً." }, 400);
  if (!/[A-Za-z؀-ۿ]/.test(password) || !/\d/.test(password)) return json({ error: "اجعل كلمة السر تحتوي على حروف وأرقام." }, 400);

  // الصلاحية بجلسة المدير نفسه
  const asAdmin = createClient(url, anonKey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: owner, error } = await asAdmin.rpc("pv_cafe_owner", { p_cafe: cafe });
  if (error) return json({ error: /[؀-ۿ]/.test(error.message) ? error.message : "غير مسموح." }, 403);
  if (!owner?.user_id) return json({ error: "لا يوجد مالك لهذا الحساب." }, 404);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: upErr } = await admin.auth.admin.updateUserById(owner.user_id, { password });
  if (upErr) {
    console.error("password", upErr.status, String(upErr.message).slice(0, 200));
    return json({ error: upErr.message?.toLowerCase().includes("weak") ? "كلمة السر ضعيفة. اختر أطول وأصعب." : "تعذّر تغيير كلمة السر. حاول بعد قليل." }, 400);
  }
  return json({ ok: true, email: owner.email });
});
