-- =========================================================
-- فحص الأمان لقاعدة PrimeView (قراءة فقط، لا يغيّر شيئاً)
-- شغّله بعد أي تعديل في القاعدة: من SQL Editor في Supabase. النتيجة الصحيحة: لا صفوف.
-- كل صف يظهر = مشكلة يجب إصلاحها قبل التسليم.
-- =========================================================

-- ١) جدول دون حماية الصفوف (RLS)
select 'جدول دون RLS' as problem, c.relname as item
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity

union all
-- ٢) صلاحية مباشرة على جدول للزائر أو المستخدم (المسموح فقط جداول موقع الشركة pv_*)
select 'صلاحية مباشرة على جدول', table_name || ' → ' || grantee || ' ' || privilege_type
  from information_schema.role_table_grants
 where table_schema = 'public' and grantee in ('anon', 'authenticated')
   and not (table_name = 'pv_content' and privilege_type = 'SELECT')
   and not (table_name in ('pv_orders', 'pv_admins') and grantee = 'authenticated' and privilege_type = 'SELECT')

union all
-- ٣) دالة SECURITY DEFINER دون search_path ثابت
select 'دالة دون search_path', n.nspname || '.' || p.proname
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('public', 'private') and p.prosecdef
   and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')

union all
-- ٤) دالة يستطيع الزائر (دون تسجيل دخول) تشغيلها وليست من القائمة المقصودة
select 'دالة مفتوحة للزائر', p.proname
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')
   and p.proname not in ('public_menu', 'public_place_order', 'public_order_status', 'public_call', 'public_calls',
                         'public_loyalty_card', 'public_loyalty_attach', 'pv_submit_order', 'pc_submit_request', 'pv_log_error')

union all
-- ٥) دالة خاصة (private) يستطيع الزائر تشغيلها، والمسموح فقط ما تحتاجه سياسات الصور والموقع
select 'دالة خاصة مكشوفة', p.proname || ' → ' || r
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(array['anon', 'authenticated']) r
 where n.nspname = 'private' and has_function_privilege(r, p.oid, 'execute')
   and p.proname not in ('pv_touch', 'pv_is_admin', 'cafe_media_can_add', 'cafe_media_ok', 'grace_days', 'sub_state', 'member_role', 'has_module')

union all
-- ٦) مفتاح خارجي دون فهرس
select 'مفتاح خارجي دون فهرس', c.conrelid::regclass::text || ' (' || c.conname || ')'
  from pg_constraint c
 where c.contype = 'f' and c.connamespace = 'public'::regnamespace
   and not exists (select 1 from pg_index i where i.indrelid = c.conrelid
                     and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey
                     and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] <@ c.conkey);
