// =========================================================
// بوابة اللوحة: دخول المدير ← التأكد أنه مدير ← رمز التحقق (إجباري، aal2) ← اللوحة.
// أول مرة: ربط تطبيق رموز التحقق (مثل Passwords على الآيفون). القفل الحقيقي في القاعدة (pv_is_admin).
// =========================================================
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { PRIMECASH_URL } from '../lib/config';
import { errText, sb } from '../lib/supabase';
import { CAPTCHA_FAIL, isCaptchaError } from '../lib/captcha';
import { AuthPage, digitsOf, useCaptcha } from '../ui/auth';
import { Logo } from '../ui/brand';
import { pushForget } from '../ui/PushBox';
import { Spinner, StateBox } from '../ui/states';

type Step = 'loading' | 'login' | 'denied' | 'mfa' | 'ready' | 'error';

export default function Gate({ children }: { children: (signOut: () => void) => ReactNode }) {
  const [step, setStep] = useState<Step>('loading');
  const [err, setErr] = useState('');
  const ready = useRef(false);

  const check = useCallback(async () => {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { ready.current = false; setStep('login'); return; }
    if (ready.current) return;   // تحديث الجلسة في الخلفية: لا نعيد فتح اللوحة (تضيع التغييرات)
    const { data: admin, error } = await sb.from('pv_admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
    if (error) { setErr(errText(error)); setStep('error'); return; }
    if (!admin) { setStep('denied'); return; }
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel !== 'aal2') { setStep('mfa'); return; }
    ready.current = true;
    setStep('ready');
  }, []);
  useEffect(() => {
    // setTimeout: لا يجوز استدعاء Supabase من داخل المستمع مباشرة (قفل الجلسة). وINITIAL_SESSION يصل عند الفتح
    const { data } = sb.auth.onAuthStateChange(() => { setTimeout(check, 0); });
    return () => data.subscription.unsubscribe();
  }, [check]);

  const signOut = useCallback(() => { pushForget().then(() => sb.auth.signOut()); }, []);
  if (step === 'ready') return <>{children(signOut)}</>;
  if (step === 'login') return <Login />;
  if (step === 'mfa') return <Mfa onDone={check} onOut={signOut} />;
  if (step === 'loading') return <div className="boot"><Logo size="lg" /><Spinner /></div>;
  return (
    <div className="boot"><Logo size="lg" />
      {step === 'denied' ? (
        <StateBox icon="lock" title="لا تملك صلاحية">
          <p>هذا الحساب ليس من إدارة PrimeView. إذا كنت صاحب نشاط أو موظفاً فبرنامجك هو برايم كاش.</p>
          <div className="row"><a className="btn btn-primary" href={PRIMECASH_URL}>فتح برايم كاش</a><button className="btn btn-ghost" type="button" onClick={signOut}>خروج</button></div>
        </StateBox>
      ) : (
        <StateBox title="تعذّر فتح اللوحة"><p>{err}</p><button className="btn" type="button" onClick={() => { setStep('loading'); check(); }}>إعادة المحاولة</button></StateBox>
      )}
    </div>
  );
}

function Login() {
  const cap = useCaptcha();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      const captchaToken = await cap.token();
      if (captchaToken === null) { setErr(CAPTCHA_FAIL); return; }
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password, options: { captchaToken } });
      cap.reset();
      if (error) setErr(isCaptchaError(error) ? CAPTCHA_FAIL : /invalid/i.test(error.message) ? 'البريد أو كلمة المرور غير صحيحة.' : errText(error));
    } finally { setBusy(false); }
  }
  return (
    <AuthPage lead="للمدير فقط. برنامج البيع للعملاء في برايم كاش.">
      <form className="form" onSubmit={submit} onFocus={cap.prime} noValidate>
        <label className="field"><span>البريد الإلكتروني</span><input className="input" type="email" dir="ltr" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="field"><span>كلمة المرور</span><input className="input" type="password" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {cap.box}
        {err && <p className="form-error" role="alert">{err}</p>}
        <button className="btn btn-primary btn-block" type="submit" disabled={busy || !email || !password}>{busy ? 'جارٍ الدخول…' : 'دخول'}</button>
      </form>
      <div className="login-links"><a href={`${PRIMECASH_URL}forgot`}>نسيت كلمة المرور؟</a><a href={PRIMECASH_URL}>فتح برايم كاش</a></div>
    </AuthPage>
  );
}

interface Enroll { qr: string; uri: string; secret: string }
function Mfa({ onDone, onOut }: { onDone: () => void; onOut: () => void }) {
  const [factor, setFactor] = useState('');
  const [enroll, setEnroll] = useState<Enroll | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const started = useRef(false);   // الربط مرة واحدة: الرجوع من تطبيق الرموز لا يبدّل الرمز المعروض

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const { data, error } = await sb.auth.mfa.listFactors();
      if (error) { setErr('تعذّر تحميل التحقق. حدّث الصفحة.'); return; }
      const ok = data.totp.find((x) => x.status === 'verified');
      if (ok) { setFactor(ok.id); return; }
      // محاولة ربط سابقة لم تكتمل: تُلغى ونبدأ من جديد
      for (const x of data.all.filter((f) => f.factor_type === 'totp' && f.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: x.id });
      const { data: en, error: e2 } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'PrimeView admin', issuer: 'PrimeView' });
      if (e2) { setErr('تعذّر بدء الربط. حدّث الصفحة وحاول مجدداً.'); return; }
      setEnroll({ qr: en.totp.qr_code, uri: en.totp.uri, secret: en.totp.secret });
      setFactor(en.id);
    })();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const c = digitsOf(code);
    if (c.length !== 6) { setErr('الرمز 6 أرقام.'); return; }
    setErr(''); setBusy(true);
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor, code: c });
    setBusy(false);
    if (error) { setErr(/fetch|network/i.test(error.message) ? 'تعذّر الاتصال. تأكد من الإنترنت.' : 'الرمز غير صحيح أو انتهت صلاحيته. اكتب الرمز الجديد من التطبيق.'); setCode(''); return; }
    onDone();
  }

  return (
    <AuthPage title={enroll ? 'تفعيل التحقق بخطوتين' : 'رمز التحقق'} lead={enroll ? undefined : 'اكتب الرقم المكوّن من 6 خانات من تطبيق رموز التحقق.'}>
      {enroll && (
        <div className="mfa-setup">
          <p className="muted small">لحماية لوحة الإدارة، اربط حسابك بتطبيق رموز التحقق (مثل «Passwords» على الآيفون) مرة واحدة فقط.</p>
          <img className="mfa-qr" src={enroll.qr} alt="رمز QR لربط تطبيق رموز التحقق" />
          <a className="btn btn-sm" href={enroll.uri}>فتح في تطبيق الرموز</a>
          <details className="more"><summary>لا تستطيع المسح؟ اكتب المفتاح يدوياً</summary><code dir="ltr">{enroll.secret}</code></details>
        </div>
      )}
      <form className="form" onSubmit={submit} noValidate>
        <label className="field"><span>الرمز</span><input className="input code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value)} /></label>
        {err && <p className="form-error" role="alert">{err}</p>}
        <button className="btn btn-primary btn-block" type="submit" disabled={busy || !factor}>{busy ? 'جارٍ التحقق…' : 'تحقق'}</button>
      </form>
      <div className="login-links"><button className="link-btn" type="button" onClick={onOut}>خروج</button></div>
    </AuthPage>
  );
}
