-- pv_0072: طلبات الأيام السابقة لصفحة «الطلبات والبيع» (تصفية موسّعة).
-- فترة حتى 31 يوماً، وحتى 500 طلب، لطاقم الطلبات عدا المطبخ. نفس شكل الطلب في orders_board.

create or replace function public.orders_history(p_cafe uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
begin
  if v_role = 'kitchen' then raise exception 'هذه الصفحة للكاشير والإدارة'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'اختر فترة صحيحة'; end if;
  if p_to - p_from > 30 then raise exception 'الفترة حتى 31 يوماً'; end if;
  return jsonb_build_object('orders', coalesce((select jsonb_agg(private.order_json(x.id, true) order by x.created_at)
    from (select o.id, o.created_at from public.orders o
           where o.cafe_id = p_cafe and o.day between p_from and p_to
           order by o.created_at desc limit 500) x), '[]'::jsonb),
    'more', (select count(*) > 500 from public.orders o where o.cafe_id = p_cafe and o.day between p_from and p_to));
end;
$$;
revoke all on function public.orders_history(uuid, date, date) from public, anon;
grant execute on function public.orders_history(uuid, date, date) to authenticated;
