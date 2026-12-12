-- pv_0053: رسائل الخادم حسب نوع النشاط (طُبّقت مباشرة عبر Supabase)
-- كانت رسائل الخادم تقول «اتصل بالمقهى» و«المنيو» لكل الأنشطة، حتى محل الورود والمتجر.
-- 1) private.place_word(p_cafe): اسم المكان حسب النوع (المطعم / المحل / محل الورود / المستودع / المدرسة / المقهى).
-- 2) كتلة DO أعادت كتابة كل دالة public/private تحتوي كلمات المقهى والمنيو بعبارات محايدة،
--    وصارت رسائل private.sched_state تستعمل place_word.
-- 3) public_place_order: «تواصل مع % مباشرة»، «أوقف % استقبال الطلبات من الصفحة»، «الطلب من الصفحة غير متاح».
-- بعد التطبيق: لا تحتوي أي دالة غير place_word على «مقه» أو «منيو».

create or replace function private.place_word(p_cafe uuid)
 returns text language sql stable security definer set search_path to ''
as $function$
  select case (select kind from public.cafes where id = p_cafe)
    when 'restaurant' then 'المطعم' when 'shop' then 'المحل' when 'flowers' then 'محل الورود'
    when 'warehouse' then 'المستودع' when 'school' then 'المدرسة' else 'المقهى' end;
$function$;
