// إرسال إشعار إلى تطبيق أندرويد (APK برايم تيم) عبر Firebase Cloud Messaging (واجهة HTTP v1).
// السر FCM_SERVICE_ACCOUNT = ملف حساب الخدمة من Firebase (JSON كامل)، يُضاف في أسرار الدوال فقط ولا يُكتب في الملفات.
// الأولوية HIGH: يصل فوراً حتى والجوال في وضع توفير البطارية.

interface ServiceAccount { project_id: string; client_email: string; private_key: string }
let account: ServiceAccount | null | undefined;
let cached: { token: string; exp: number } | null = null;

function sa(): ServiceAccount | null {
  if (account !== undefined) return account;
  try {
    const a = JSON.parse(Deno.env.get("FCM_SERVICE_ACCOUNT") ?? "");
    account = a?.project_id && a?.client_email && a?.private_key ? a : null;
  } catch { account = null; }
  return account;
}
export const fcmReady = () => !!sa();

const b64u = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = ""; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function accessToken(a: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - 60 > now) return cached.token;
  const pem = a.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64u(JSON.stringify({ iss: a.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const sig = b64u(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claims}`)));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claims}.${sig}` }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.access_token) throw new Error(`fcm-token ${res.status}`);
  cached = { token: out.access_token, exp: now + Number(out.expires_in || 3600) };
  return cached.token;
}

export interface FcmMessage { title: string; body: string; path: string; tag: string; cafe?: string | null; ttl?: number }

/** النتيجة: 'ok' وصل، 'gone' الرمز لم يعد صالحاً (يُحذف الجهاز)، 'fail' خطأ مؤقت */
export async function sendFcm(token: string, m: FcmMessage): Promise<"ok" | "gone" | "fail"> {
  const a = sa();
  if (!a) return "fail";
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
    method: "POST", signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${await accessToken(a)}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        data: { title: m.title, body: m.body, path: m.path || "", tag: m.tag || "", cafe: m.cafe ?? "" },
        android: {
          priority: "HIGH",
          ttl: `${m.ttl ?? 600}s`,
          notification: { title: m.title, body: m.body, tag: m.tag || undefined, channel_id: "alerts", sound: "default", default_vibrate_timings: true, notification_priority: "PRIORITY_MAX", visibility: "PUBLIC" },
        },
      },
    }),
  });
  if (res.ok) return "ok";
  const txt = (await res.text()).slice(0, 300);
  console.error("fcm", res.status, txt);
  return res.status === 404 || /UNREGISTERED|registration-token-not-registered/i.test(txt) ? "gone" : "fail";
}
