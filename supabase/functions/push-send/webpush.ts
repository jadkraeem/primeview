// بروتوكول Web Push بأدوات المتصفح القياسية (WebCrypto) دون مكتبات:
// تشفير الرسالة لجهاز واحد (RFC 8291، aes128gcm) وتوقيع الخادم (VAPID، RFC 8292).
const enc = new TextEncoder();
type Bytes = Uint8Array<ArrayBuffer>;

export const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64u = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const concat = (...a: Uint8Array[]): Bytes => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of a) { out.set(x, i); i += x.length; }
  return out;
};
const EC = { name: "ECDH", namedCurve: "P-256" } as const, SIGN = { name: "ECDSA", namedCurve: "P-256" } as const;

export async function newKeys() {
  const k = await crypto.subtle.generateKey(SIGN, true, ["sign", "verify"]);
  return { public: b64u(await crypto.subtle.exportKey("raw", k.publicKey)), private: await crypto.subtle.exportKey("jwk", k.privateKey) };
}
export async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, len: number): Promise<Bytes> {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, len * 8));
}

/** رسالة مشفّرة لا يفتحها إلا الجهاز المقصود */
export async function encrypt(text: string, p256dh: string, auth: string): Promise<Bytes> {
  const ua = unb64u(p256dh), me = await crypto.subtle.generateKey(EC, true, ["deriveBits"]);
  const mine = new Uint8Array(await crypto.subtle.exportKey("raw", me.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, EC, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, me.privateKey, 256));
  const ikm = await hkdf(unb64u(auth), shared, concat(enc.encode("WebPush: info\0"), ua, mine), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, concat(enc.encode("Content-Encoding: aes128gcm\0")), 16);
  const nonce = await hkdf(salt, ikm, concat(enc.encode("Content-Encoding: nonce\0")), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(enc.encode(text), new Uint8Array([2]))));
  return concat(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, body);
}

export async function vapid(endpoint: string, keys: { public: string; private: JsonWebKey }, subject: string) {
  const part = (o: unknown) => b64u(enc.encode(JSON.stringify(o)));
  const head = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })}`;
  const k = await crypto.subtle.importKey("jwk", keys.private, SIGN, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, enc.encode(head));
  return `vapid t=${head}.${b64u(sig)}, k=${keys.public}`;
}
