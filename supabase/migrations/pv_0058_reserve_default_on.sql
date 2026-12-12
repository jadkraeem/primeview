-- pv_0058 (طُبّق عبر Supabase): حجز الطاولات مفعّل تلقائياً للمقهى والمطعم المشتركين بالإضافة.
alter table public.biz_hours alter column reserve_enabled drop not null, alter column reserve_enabled set default null;
create or replace function private.reserve_on(p_cafe uuid)
 returns boolean language sql stable security definer set search_path to ''
as $f$
  select private.booking_on(p_cafe) and coalesce(
    (select h.reserve_enabled from public.biz_hours h where h.cafe_id = p_cafe),
    (select c.kind in ('cafe', 'restaurant') from public.cafes c where c.id = p_cafe), false);
$f$;
-- ثم استُبدل فحص reserve_enabled بـ private.reserve_on في: public_schedule, public_table_day, private.reserve_free, table_res_list
-- وبلا صف ساعات: اليوم كله متاح (coalesce(h.enabled,false)) ومدة الحجز 90 دقيقة افتراضياً.
