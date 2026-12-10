-- =========================================================
-- pv_0024: التحقق بخطوتين إجباري لمدير PrimeView
-- كل صلاحيات المدير (محتوى الموقع، طلبات الباقات، تفعيل المقاهي وتجديدها ووحداتها، صور الموقع)
-- تمرّ عبر private.pv_is_admin(). الآن لا تعمل إلا إذا دخل المدير بكلمة المرور + رمز التحقق
-- (مستوى الجلسة aal2). من يسرق كلمة المرور وحدها لا يستطيع شيئاً.
-- قراءة سطر المدير نفسه (pv_admins_self_read) تبقى كما هي: بها تعرف صفحة الإدارة أن تطلب الرمز.
-- =========================================================

create or replace function private.pv_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pv_admins where user_id = auth.uid())
     and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;

revoke all on function private.pv_is_admin() from public, anon;
grant execute on function private.pv_is_admin() to authenticated;
