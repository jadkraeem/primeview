// =========================================================
// إشعارات المدير على هذا الجهاز: طلب جديد للشركة أو لبرايم كاش، أو تجربة مجانية بدأت (pv_0041)، أو ملخص محادثة خدمة عملاء انتهت (pv_0076)، أو خطأ جديد عند العملاء (pv_0088).
// الآيفون يسمح بها بعد تثبيت اللوحة على الشاشة الرئيسية.
// =========================================================
import { useEffect, useState } from 'react';
import { BellOff, BellRing, Send } from 'lucide-react';
import { PUSH_PUBLIC_KEY, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../lib/config';
import { errText, sb } from '../lib/supabase';
import { useToast } from './toast';

/** أنواع إشعارات المدير: طلبات، وخدمة العملاء، وتنبيهات الأخطاء (pv_0088) */
const KINDS = ['lead', 'support', 'error'];
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const iosNotInstalled = () => /iPad|iPhone|iPod/.test(navigator.userAgent) && (navigator as { standalone?: boolean }).standalone !== true;
const b64u = (b: ArrayBuffer | null) => (b ? btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');
const keyBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function reg() { await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`); return navigator.serviceWorker.ready; }
async function current() {
  const r = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
  return r?.scope.endsWith(import.meta.env.BASE_URL) ? r.pushManager.getSubscription() : null;
}
/** عند الخروج من اللوحة: لا تصل الطلبات إلى من يستعمل الجهاز بعدك */
export async function pushForget() {
  if (!supported()) return;
  const stop = (async () => { const s = await current(); if (s) { await sb.rpc('push_off', { p_endpoint: s.endpoint }); await s.unsubscribe(); } })().catch(() => undefined);
  await Promise.race([stop, new Promise((r) => setTimeout(r, 3000))]);
}

export function PushBox() {
  const toast = useToast();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!supported()) return;
    current().then(async (s) => {
      const ok = !!s && Notification.permission === 'granted' && !!(await sb.rpc('push_state', { p_endpoint: s.endpoint })).data;
      setOn(ok);
      // جهاز فُعّلت عليه الإشعارات قبل إضافة نوع جديد: يُحدَّث بهدوء ليصله
      if (ok && s) await sb.rpc('push_on', { p_app: 'admin', p_endpoint: s.endpoint, p_p256dh: b64u(s.getKey('p256dh')), p_auth: b64u(s.getKey('auth')), p_kinds: KINDS });
    }).catch(() => setOn(false));
  }, []);
  const run = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); } };

  const enable = () => run(async () => {
    const ok = await Notification.requestPermission();
    if (ok !== 'granted') throw new Error('الإشعارات غير مسموحة لهذا الموقع. اسمح بها من إعدادات المتصفح ثم حاول مرة أخرى.');
    const r = await reg();
    const s = await r.pushManager.getSubscription() || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUSH_PUBLIC_KEY) }).catch(() => { throw new Error('تعذّر الاشتراك في الإشعارات. تأكد من الإنترنت وحاول مرة أخرى.'); });
    const { error } = await sb.rpc('push_on', { p_app: 'admin', p_endpoint: s.endpoint, p_p256dh: b64u(s.getKey('p256dh')), p_auth: b64u(s.getKey('auth')), p_kinds: KINDS });
    if (error) throw new Error(errText(error));
    setOn(true); toast('فُعّلت الإشعارات على هذا الجهاز ✓');
  });
  const test = () => run(async () => {
    const { data: { session } } = await sb.auth.getSession();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/push-send`, { method: 'POST', headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session?.access_token || ''}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'test', endpoint: (await current())?.endpoint || '' }) }).catch(() => null);
    const out = await res?.json().catch(() => null);
    if (!res?.ok) throw new Error(out?.error || 'تعذّر إرسال التجربة.');
    toast('أُرسل إشعار تجربة، يصلك خلال ثوانٍ');
  });

  if (!supported() && !iosNotInstalled()) return null;
  return (
    <section className="card push-box">
      <BellRing size={22} aria-hidden />
      <span><b>إشعارات الطلبات وخدمة العملاء والأخطاء</b><small className="muted">{!supported() ? 'على الآيفون: ثبّت اللوحة على الشاشة الرئيسية من زر المشاركة، ثم افتحها من أيقونتها وفعّل الإشعارات.' : on ? 'يصلك على هذا الجهاز كل طلب جديد، وكل تجربة تبدأ، وملخص كل محادثة خدمة عملاء فور انتهائها، وكل خطأ جديد عند عملائك، حتى واللوحة مغلقة.' : 'اعرف بكل طلب جديد، وكل تجربة تبدأ، وملخص كل محادثة خدمة عملاء، وكل خطأ يقع عند عملائك، لحظة وصولها، حتى واللوحة مغلقة.'}</small></span>
      {supported() && on === false && <button className="btn btn-primary btn-sm" type="button" disabled={busy} onClick={enable}><BellRing size={15} /> تفعيل</button>}
      {on && <><button className="btn btn-sm" type="button" disabled={busy} onClick={test}><Send size={15} /> تجربة</button><button className="btn btn-sm btn-ghost" type="button" disabled={busy} onClick={() => run(async () => { await pushForget(); setOn(false); })}><BellOff size={15} /> إيقاف</button></>}
    </section>
  );
}
