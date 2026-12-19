// PrimeView — تطبيق العمال الموحّد: التسجيل برمز الدعوة والدخول بالجوال أو البريد مع الرمز السري (pv_0077)
// action = "join":  رمز الدعوة + الاسم + الجوال أو البريد + الرمز السري ← حساب جديد، أو إضافة المشروع لحساب موجود (برمزه السري)
// action = "link_owner": جلسة مدير مشروع خاص ← تحقق عبر جسره ← دعوة مالك لمرة واحدة (pv_0084)
// action = "login": الجوال أو البريد + الرمز السري ← رمز دخول لمرة واحدة (token_hash) يُستعمل في verifyOtp داخل المتصفح.
// action = "bio-*": الدخول بالبصمة (pv_0104): المفتاح العام فقط يُحفظ، ويوقّع الجوال تحدياً يُستعمل مرة واحدة.
// حساب الموظف ببريد داخلي (@pin.primeview.app) لا يُرسل إليه شيء؛ رقمه أو بريده الحقيقي في team_people للدخول فقط.
// المفتاح السري يأتي من بيئة Supabase تلقائياً ولا يُكتب في أي ملف.
import { createClient } from "npm:@supabase/supabase-js@2";
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from "npm:@simplewebauthn/server@13.1.1";

const ALLOWED_ORIGINS = ["https://jadkraeem.github.io"];
const RP = "jadkraeem.github.io";
const KEY_ID = /^[A-Za-z0-9_-]{16,400}$/;
const WEAK = new Set(["1234", "12345", "123456", "0123", "4321", "654321"]);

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

/** الجوال: أرقام فقط بالمفتاح الدولي (09xxxxxxxx السوري ← 9639xxxxxxxx)، أو البريد بحروف صغيرة */
function identOf(raw: unknown): { ident: string; phone: string; email: string } | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (s.includes("@")) {
    const email = s.toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.endsWith("@pin.primeview.app")) return null;
    return { ident: email, phone: "", email };
  }
  let d = s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0)).replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  else if (/^09\d{8}$/.test(d)) d = "963" + d.slice(1);
  if (!/^\d{8,15}$/.test(d)) return null;
  return { ident: d, phone: d, email: "" };
}

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
/** توقيع أندرويد بصيغة DER ← الصيغة الخام (64 بايت) */
function rawSig(der: Uint8Array): Uint8Array {
  const out = new Uint8Array(64);
  let i = 2;
  for (const at of [0, 32]) {
    if (der[i] !== 2) throw new Error("sig");
    const len = der[i + 1];
    let n = der.slice(i + 2, i + 2 + len);
    while (n.length > 32 && n[0] === 0) n = n.slice(1);
    if (n.length > 32) throw new Error("sig");
    out.set(n, at + 32 - n.length);
    i += 2 + len;
  }
  return out;
}
const appKey = (pub: string) => crypto.subtle.importKey("spki", bytes(pub), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
const appOk = async (pub: string, sig: string, challenge: string) =>
  await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, await appKey(pub), rawSig(bytes(sig)), new TextEncoder().encode(challenge));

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
  // ---------- ربط مدير مشروع خاص (مثل ديلي دوز) بلا رمز يصدره أحد ----------
  // جسر المشروع المسجّل يؤكد أن صاحب الجلسة مدير فيه، ثم تُنشأ دعوة مالك لمرة واحدة ويُفتح التطبيق بها.
  if (body.action === "link_owner") {
    const project = typeof body.project === "string" ? body.project : "";
    const extToken = typeof body.ext_token === "string" ? body.ext_token : "";
    if (!/^[a-z0-9-]{2,40}$/.test(project) || extToken.length < 20) return json({ error: "طلب غير صالح." }, 400);
    const { data: bridge } = await admin.rpc("team_project_bridge", { p_project: project });
    if (typeof bridge !== "string" || !bridge.startsWith("https://")) return json({ error: "المشروع غير مربوط بتطبيق الفريق." }, 400);
    let me: { uid?: string; role?: string; name?: string; error?: string } = {};
    try {
      const r = await fetch(bridge, { method: "POST", headers: { "Content-Type": "application/json", "Origin": ALLOWED_ORIGINS[0] }, body: JSON.stringify({ action: "whoami", token: extToken }) });
      me = await r.json();
    } catch { return json({ error: "تعذّر الاتصال بالمشروع. حاول بعد قليل." }, 502); }
    if (!me.uid) return json({ error: me.error ?? "انتهت جلستك في المشروع. ادخل من جديد." }, 401);
    if (me.role !== "manager") return json({ error: "ربط الفريق للمدير فقط." }, 403);
    const { data, error } = await admin.rpc("team_link_owner", { p_project: project, p_ext: me.uid, p_name: me.name ?? "" });
    if (error || !data?.code) return json({ error: "تعذّر الربط. حاول بعد قليل." }, 500);
    return json({ code: data.code });
  }

  /** رمز دخول لمرة واحدة لحساب الموظف */
  const tokenFor = async (email: string) => {
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
    return link.error ? null : link.data?.properties?.hashed_token ?? null;
  };

  // ---------- البصمة (pv_0104) ----------
  if (typeof body.action === "string" && body.action.startsWith("bio-")) {
    const bio = async (action: string, p: Record<string, unknown>) => { const { data, error } = await admin.rpc("team_bio", { p_action: action, p }); if (error) throw error; return data; };
    const take = (id: unknown) => { const v = str(id, 36); return /^[0-9a-f-]{36}$/i.test(v) ? bio("take", { id: v }) : null; };
    try {
      if (body.action === "bio-login-start") {
        const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x): x is string => typeof x === "string" && KEY_ID.test(x)).slice(0, 5);
        if (!ids.length) return json({ error: "لا توجد بصمة على هذا الجهاز." }, 400);
        const options = await generateAuthenticationOptions({ rpID: RP, userVerification: "required", allowCredentials: ids.map((id) => ({ id, transports: ["internal" as const] })) });
        return json({ id: await bio("challenge", { challenge: options.challenge }), options });
      }
      if (body.action === "bio-login") {
        const ch = await take(body.id);
        if (!ch || ch.user_id) return json({ error: "انتهت المهلة. حاول مرة أخرى." }, 401);
        const res = body.response as Record<string, unknown> | undefined, app = body.app as { key?: string; sig?: string } | undefined;
        const credId = str(res ? res.id : app?.key, 400);
        const k = KEY_ID.test(credId) ? await bio("get", { id: credId }) : null;
        if (!k) return json({ error: "هذه البصمة لم تعد مفعّلة. ادخل بالرمز السري ثم فعّلها من جديد." }, 401);
        let counter = Number(k.counter), good = false;
        try {
          if (res && k.kind === "web") {
            const v = await verifyAuthenticationResponse({ response: res as never, expectedChallenge: ch.challenge, expectedOrigin: ALLOWED_ORIGINS, expectedRPID: RP, requireUserVerification: true,
              credential: { id: k.id, publicKey: bytes(k.public_key), counter } });
            good = v.verified; counter = v.authenticationInfo.newCounter;
          } else if (app && k.kind === "app") good = await appOk(k.public_key, str(app.sig, 400), ch.challenge);
        } catch { good = false; }
        if (!good) return json({ error: "لم تُقبل البصمة. حاول مرة أخرى أو ادخل بالرمز السري." }, 401);
        await bio("used", { id: k.id, counter });
        const hash = await tokenFor(k.email);
        return hash ? json({ token_hash: hash }) : json({ error: "تعذّر الدخول. حاول بعد قليل." }, 500);
      }
      // تفعيل البصمة: لصاحب الجلسة على جهازه
      if (body.action === "bio-start" || body.action === "bio-add") {
        const { data: u, error: ue } = await admin.auth.getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, ""));
        if (ue || !u?.user) return json({ error: "انتهت الجلسة. سجّل الدخول من جديد." }, 401);
        const me = await bio("me", { user: u.user.id });
        if (!me?.ok) return json({ error: me ? "أوقفت الإدارة الدخول بالبصمة." : "هذا الحساب لا يدعم الدخول بالبصمة." }, 403);
        if (body.action === "bio-start") {
          const options = await generateRegistrationOptions({ rpName: "برايم تيم", rpID: RP, userName: me.name || "برايم تيم", userDisplayName: me.name || "برايم تيم",
            attestationType: "none", authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" } });
          return json({ id: await bio("challenge", { challenge: options.challenge, user: u.user.id }), options });
        }
        const ch = await take(body.id);
        if (!ch || ch.user_id !== u.user.id) return json({ error: "انتهت المهلة. حاول مرة أخرى." }, 400);
        let row: { id: string; kind: string; key: string; counter: number } | null = null;
        try {
          if (body.response) {
            const v = await verifyRegistrationResponse({ response: body.response as never, expectedChallenge: ch.challenge, expectedOrigin: ALLOWED_ORIGINS, expectedRPID: RP, requireUserVerification: true });
            if (v.verified && v.registrationInfo) row = { id: v.registrationInfo.credential.id, kind: "web", key: b64u(v.registrationInfo.credential.publicKey), counter: v.registrationInfo.credential.counter };
          } else {
            const app = body.app as { key?: string; pub?: string; sig?: string };   // يوقّع التحدي بعد البصمة حتى يُقبل مفتاحه
            if (KEY_ID.test(str(app.key, 400)) && await appOk(str(app.pub, 400), str(app.sig, 400), ch.challenge)) row = { id: str(app.key, 400), kind: "app", key: b64u(bytes(str(app.pub, 400))), counter: 0 };
          }
        } catch { row = null; }
        if (!row) return json({ error: "تعذّر تفعيل البصمة. حاول مرة أخرى." }, 400);
        await bio("add", { ...row, user: u.user.id, device: str(body.device, 80) });
        return json({ ok: true, key: row.id });
      }
      return json({ error: "طلب غير معروف." }, 400);
    } catch (e) {
      console.error("bio", String((e as { message?: string })?.message ?? e).slice(0, 200));
      return json({ error: "تعذّر التحقق من البصمة. حاول مرة أخرى." }, 500);
    }
  }

  const ip = req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const pin = typeof body.pin === "string" ? body.pin.trim() : "";
  const who = identOf(body.ident);
  if (!who) return json({ error: "اكتب رقم جوالك بالمفتاح الدولي (مثل 9639xxxxxxxx) أو بريدك الإلكتروني." }, 400);
  if (!/^\d{4,6}$/.test(pin)) return json({ error: "الرمز السري من 4 إلى 6 أرقام." }, 400);

  const svc = (action: string, args: Record<string, unknown>) => admin.rpc("team_service", { p_action: action, p_args: args });
  /** التحقق من الرمز السري لحساب موجود (مع حد المحاولات) */
  const check = async () => {
    const { data, error } = await svc("check", { ident: who.ident, pin, ip });
    if (error) return { error: "تعذّر التحقق. حاول بعد قليل.", status: 500 };
    if (data?.error || !data?.email) return { error: data?.error ?? "الرقم أو البريد أو الرمز السري غير صحيح.", status: 401 };
    return { user_id: data.user_id as string, email: data.email as string };
  };

  // ---------- الدخول ----------
  if (body.action === "login") {
    const c = await check();
    if ("error" in c) return json({ error: c.error }, c.status);
    const hash = await tokenFor(c.email);
    if (!hash) return json({ error: "تعذّر الدخول. حاول بعد قليل." }, 500);
    return json({ token_hash: hash });
  }

  // ---------- التسجيل برمز الدعوة ----------
  if (body.action === "join") {
    const code = typeof body.code === "string" ? body.code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    if (code.length !== 8) return json({ error: "رمز الدعوة 8 خانات، مثل K7M2-Q9TX." }, 400);
    const { data: inv } = await admin.rpc("team_invite_peek", { p_code: code });
    if (!inv) return json({ error: "رمز الدعوة غير صالح أو مستخدم أو انتهت مدته. اطلب رمزاً جديداً من الإدارة." }, 400);

    const found = await svc("find", { ident: who.ident });
    if (found.error) return json({ error: "تعذّر التسجيل. حاول بعد قليل." }, 500);
    let userId = found.data?.user_id as string | null;
    let email = "";
    let created = false;

    if (userId) {
      // حساب موجود: نضيف المشروع إليه بعد التحقق من رمزه السري
      const c = await check();
      if ("error" in c) return json({ error: c.status === 401 ? "هذا الرقم أو البريد مسجّل من قبل. اكتب رمزك السري الحالي لإضافة هذا العمل إلى حسابك." : c.error }, c.status);
      email = c.email;
    } else {
      if (name.length < 2 || name.length > 40) return json({ error: "اكتب اسمك (من حرفين إلى 40 حرفاً)." }, 400);
      if (/^(\d)\1+$/.test(pin) || WEAK.has(pin)) return json({ error: "اختر رمزاً سرياً أصعب من هذا." }, 400);
      email = `team-${crypto.randomUUID()}@pin.primeview.app`;
      const made = await admin.auth.admin.createUser({
        email, password: crypto.randomUUID() + crypto.randomUUID(), email_confirm: true, user_metadata: { name, pin_account: true, team: true },
      });
      userId = made.data?.user?.id ?? null;
      if (made.error || !userId) return json({ error: "تعذّر إنشاء الحساب. حاول بعد قليل." }, 500);
      created = true;
      const reg = await svc("register", { user_id: userId, name, phone: who.phone, email: who.email, pin });
      if (reg.error) {
        await admin.auth.admin.deleteUser(userId);
        return json({ error: /duplicate|unique/i.test(reg.error.message) ? "هذا الرقم أو البريد مسجّل من قبل." : "تعذّر التسجيل. حاول بعد قليل." }, 400);
      }
    }

    const joined = await svc("join", { code, user_id: userId });
    if (joined.error) {
      if (created) await admin.auth.admin.deleteUser(userId!);
      const m = joined.error.message ?? "";
      return json({ error: /[؀-ۿ]/.test(m) ? m : "تعذّر التسجيل. حاول بعد قليل." }, 400);
    }
    const hash = await tokenFor(email);
    if (!hash) return json({ error: "سُجّلت بنجاح. ادخل الآن برقمك أو بريدك والرمز السري." }, 200);
    return json({ token_hash: hash, role: joined.data?.role ?? null });
  }
  return json({ error: "طلب غير معروف." }, 400);
});
