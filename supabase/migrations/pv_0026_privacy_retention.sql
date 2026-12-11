-- pv_0026: مدة الاحتفاظ بالبيانات الشخصية (قرار المالك: سنة واحدة للطلبات)
-- كل ليلة تعمل private.privacy_retention():
--   ١) الطلبات الأقدم من سنة: يُمسح اسم الزبون ورقمه وملاحظته. تبقى المبالغ والأصناف والتواريخ للتقارير والمحاسبة.
--      (المشغّلات على orders تعمل فقط عند تغيير status / paid_at / loyalty_card_id، فالمسح لا يسجّل تعديلات ولا يغيّر نقاط الولاء)
--   ٢) محاولات دخول الموظفين بالرمز: عنوان IP يلزم 15 دقيقة فقط للحدّ من التخمين، فيُمسح بعد يوم.
-- المسح بالتحديث فقط (لا حذف صفوف)، فلا تختل أرقام الطلبات ولا التقارير.

create extension if not exists pg_cron;

create or replace function private.privacy_retention()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orders int;
  v_pins int;
begin
  update public.orders
     set customer_name = '', customer_phone = '', note = ''
   where created_at < now() - interval '1 year'
     and (customer_name <> '' or customer_phone <> '' or note <> '');
  get diagnostics v_orders = row_count;

  update public.pin_attempts
     set ip = ''
   where at < now() - interval '1 day'
     and ip <> '';
  get diagnostics v_pins = row_count;

  return jsonb_build_object('orders', v_orders, 'pin_attempts', v_pins, 'at', now());
end;
$$;

revoke all on function private.privacy_retention() from public, anon, authenticated;

-- كل يوم 01:20 بتوقيت UTC (04:20 بتوقيت دمشق). الاسم نفسه يحدّث الجدولة إن وُجدت.
select cron.schedule('pv-privacy-retention', '20 1 * * *', $cron$select private.privacy_retention()$cron$);
