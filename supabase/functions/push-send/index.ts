// PrimeView — إرسال إشعارات الجوال: إشعارات المتصفح، وتطبيق أندرويد عبر الاتصال الدائم (rt:)، وFCM احتياطاً لعملاء خارج سوريا
// action = "job":  من القاعدة فقط (السر الداخلي x-push-secret): حدث جديد ← الأجهزة المعنية.
// action = "test": إشعار تجربة إلى جهاز المستخدم نفسه (جلسته).
// action = "key":  المفتاح العام للاشتراك (ويُولَّد زوج المفاتيح أول مرة). المفتاح الخاص لا يخرج من الخادم.
import { createClient } from "npm:@supabase/supabase-js@2";
import { encrypt, newKeys, vapid } from "./webpush.ts";
import { sendFcm } from "./fcm.ts";

const ALLOWED_ORIGINS = ["https://jadkraeem.github.io"];
const SUBJECT = "https://jadkraeem.github.io/primecash/";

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
interface Device { id: number; endpoint: string; p256dh: string; auth: string }
interface Message { title: string; body: string; path: string; tag: string; cafe?: string | null; ttl?: number }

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

  async function keys() {
    let { data } = await admin.rpc("push_keys");
    if (data && !data.public) {
      const k = await newKeys();
      ({ data } = await admin.rpc("push_keys", { p_public: k.public, p_private: k.private }));   // المحفوظ أولاً هو المعتمد
    }
    if (!data?.public) throw new Error("keys");
    return data as { public: string; private: JsonWebKey };
  }
  async function send(all: Device[], m: Message) {
    const ok: number[] = [], gone: number[] = [], fail: number[] = [];
    // تطبيق أندرويد دون Google: بثّ مباشر على قناة الجهاز السرية + صندوق لما يفوته (pv_0094)
    const live = all.filter((d) => d.endpoint.startsWith("rt:")), devices = all.filter((d) => !d.endpoint.startsWith("rt:"));
    if (live.length) {
      const { error } = await admin.rpc("push_live", { p_ids: live.map((d) => d.id), p_msg: { title: m.title, body: m.body, path: m.path || "", tag: m.tag || "", cafe: m.cafe ?? "" } });
      (error ? fail : ok).push(...live.map((d) => d.id));
      if (error) console.error("live", error.message);
    }
    const k = devices.some((d) => !d.endpoint.startsWith("fcm:")) ? await keys() : null;
    const text = JSON.stringify({ title: m.title, body: m.body, path: m.path, tag: m.tag, cafe: m.cafe ?? null });
    await Promise.all(devices.map(async (d) => {
      // تطبيق أندرويد (APK): عبر خدمة Google مباشرة
      if (d.endpoint.startsWith("fcm:")) {
        try { const r = await sendFcm(d.endpoint.slice(4), m); (r === "ok" ? ok : r === "gone" ? gone : fail).push(d.id); }
        catch (e) { fail.push(d.id); console.error("fcm", String(e).slice(0, 200)); }
        return;
      }
      try {
        const res = await fetch(d.endpoint, {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
          headers: { Authorization: await vapid(d.endpoint, k!, SUBJECT), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(m.ttl ?? 600), Urgency: "high" },
          body: await encrypt(text, d.p256dh, d.auth),
        });
        if (res.ok) ok.push(d.id);
        else { (res.status === 404 || res.status === 410 ? gone : fail).push(d.id); console.error("push", res.status, new URL(d.endpoint).host, (await res.text()).slice(0, 200)); }
      } catch (e) { fail.push(d.id); console.error("push", new URL(d.endpoint).host, String(e).slice(0, 200)); }
    }));
    if (all.length) await admin.rpc("push_result", { p_ok: ok, p_gone: gone, p_fail: fail });
    return { sent: ok.length, gone: gone.length, failed: fail.length };
  }

  try {
    if (body.action === "job") {
      const { data, error } = await admin.rpc("push_job", { p_secret: req.headers.get("x-push-secret") ?? "", p_kind: String(body.kind ?? ""), p_id: String(body.id ?? "") });
      if (error) return json({ error: "غير مسموح." }, 403);
      return json(data ? await send(data.devices, data) : { sent: 0 });
    }
    if (body.action === "key") return json({ key: (await keys()).public });
    if (body.action === "test") {
      const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      const { data: who } = jwt ? await admin.auth.getUser(jwt) : { data: null };
      if (!who?.user) return json({ error: "سجّل الدخول أولاً." }, 401);
      const { data: d } = await admin.rpc("push_device", { p_user: who.user.id, p_endpoint: String(body.endpoint ?? "") });
      if (!d) return json({ error: "فعّل الإشعارات على هذا الجهاز أولاً." }, 400);
      const r = await send([d], { title: "الإشعارات تعمل ✓", body: "ستصلك هنا التنبيهات التي اخترتها، حتى والتطبيق مغلق.", path: "", tag: "test", ttl: 60 });
      return r.sent ? json({ ok: true }) : json({ error: "تعذّر الإرسال إلى هذا الجهاز. أوقف الإشعارات ثم فعّلها من جديد." }, 502);
    }
    return json({ error: "طلب غير معروف." }, 400);
  } catch (e) {
    console.error(String(e).slice(0, 300));
    return json({ error: "تعذّر تنفيذ الطلب. حاول بعد قليل." }, 500);
  }
});
