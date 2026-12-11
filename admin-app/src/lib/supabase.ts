// عميل Supabase للوحة. جلسة المدير منفصلة عن جلسة برايم كاش (المفتاح الافتراضي، نفس صفحة الإعدادات القديمة).
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config';

export const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

/** رسالة الخطأ بالعربية: رسالة القاعدة إن كانت عربية، وإلا رسالة عامة واضحة */
export function errText(error: unknown): string {
  const m = (error as { message?: string } | null)?.message || '';
  if (/[؀-ۿ]/.test(m)) return m;
  if (/fetch|network|failed to/i.test(m)) return 'تعذّر الاتصال. تأكد من الإنترنت وحاول مرة أخرى.';
  if (/permission|row-level|jwt/i.test(m)) return 'انتهت جلسة الإدارة أو لا تملك صلاحية. سجّل الدخول من جديد.';
  return 'حدث خطأ، حاول مرة أخرى.';
}
