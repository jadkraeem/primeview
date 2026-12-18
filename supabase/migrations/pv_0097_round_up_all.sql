-- pv_0097: التقريب شامل وللأعلى بخطوة المحل (5 أو 10، pv_0095)
-- يشمل: عروض الأصناف (offer_price)، وخصم الطلب عند الدفع وفي «تعديل الطلب»، وسعر السفري الجماعي، وزر «تقريب الأسعار».
-- القاعدة: السعر بعد أي خصم يُقرَّب للأعلى لأقرب خطوة، ولا يتجاوز السعر قبل الخصم.

-- تقريب للأعلى بخطوة المحل
create or replace function private.round_up(p_cafe uuid, p_v numeric)
returns bigint language sql stable security definer set search_path to '' as $$
  select (ceil(round(p_v / s, 6)) * s)::bigint from (select private.fx_step(p_cafe) as s) x
$$;
revoke all on function private.round_up(uuid, numeric) from public, anon, authenticated;

-- الخطوة لأي عضو في المحل (للمعاينة في شاشات الدفع وتعديل الطلب)
create or replace function public.price_round_step(p_cafe uuid)
returns int language plpgsql stable security definer set search_path to '' as $$
begin
  if private.member_role(p_cafe) is null then raise exception 'غير مسموح'; end if;
  return private.fx_step(p_cafe);
end;
$$;
revoke all on function public.price_round_step(uuid) from public, anon;
grant execute on function public.price_round_step(uuid) to authenticated;

-- سعر العرض: بعد الخصم يُقرَّب للأعلى
create or replace function private.offer_price(p_cafe uuid, p_item bigint, p_cat bigint, p_price integer)
returns integer language sql stable security definer set search_path to '' as $$
  select case when d < p_price then least(p_price, greatest(0, private.round_up(p_cafe, d)))::integer else p_price end
  from (
    select greatest(0, least(p_price, coalesce(min(case o.discount_type
             when 'percent' then p_price - round(p_price * o.discount_value / 100.0)::integer
             else p_price - o.discount_value end), p_price))) as d
      from public.offers o
     where o.cafe_id = p_cafe and o.kind = 'discount' and o.active and o.deleted_at is null and o.discount_value > 0
       and (o.starts_at is null or o.starts_at <= now()) and (o.ends_at is null or o.ends_at > now())
       and case o.scope when 'all' then not p_item = any (o.except_ids)
                        when 'category' then o.category_id = p_cat and not p_item = any (o.except_ids)
                        else p_item = any (o.item_ids) end
  ) x
$$;

-- خصم الطلب: الإجمالي بعده يُقرَّب للأعلى
create or replace function private.order_retotal(p_order bigint)
returns bigint language plpgsql security definer set search_path to '' as $$
declare v_sum bigint; v_pct numeric; v_cut bigint; v_cafe uuid;
begin
  select coalesce(sum(price::bigint * qty), 0) into v_sum from public.order_lines where order_id = p_order;
  select discount_pct, cafe_id into v_pct, v_cafe from public.orders where id = p_order;
  v_cut := case when coalesce(v_pct, 0) > 0 then v_sum - least(v_sum, private.round_up(v_cafe, v_sum - round(v_sum * v_pct / 100))) else 0 end;
  update public.orders set total = v_sum - v_cut, discount = v_cut, updated_at = now() where id = p_order;
  return v_sum - v_cut;
end $$;

do $$
declare d text; o text;
begin
  -- خصم الدفع (order_pay)
  d := pg_get_functiondef('public.order_pay(uuid,bigint,text,numeric,text)'::regprocedure); o := d;
  d := replace(d, 'v_disc := round(v_base * v_pct / 100);', 'v_disc := v_base - least(v_base, private.round_up(p_cafe, v_base - round(v_base * v_pct / 100)));');
  if d = o then raise exception 'order_pay: النص المتوقع غير موجود'; end if;
  execute d;

  -- سعر السفري الجماعي: للأعلى
  d := pg_get_functiondef('public.menu_bulk_price_out(uuid,bigint,text,numeric,integer)'::regprocedure); o := d;
  d := replace(d, 'v_new := (round((case when p_mode', 'v_new := (ceil((case when p_mode');
  if d = o then raise exception 'menu_bulk_price_out: النص المتوقع غير موجود'; end if;
  execute d;

  -- زر «تقريب الأسعار»: للأعلى
  d := pg_get_functiondef('public.menu_round_prices(uuid,integer)'::regprocedure); o := d;
  d := replace(d, 'greatest(p_step, round(i.price::numeric / p_step) * p_step)', 'greatest(p_step, ceil(i.price::numeric / p_step) * p_step)');
  d := replace(d, 'greatest(p_step, round(i.price_out::numeric / p_step) * p_step)', 'greatest(p_step, ceil(i.price_out::numeric / p_step) * p_step)');
  if position('round(i.price' in d) > 0 or d = o then raise exception 'menu_round_prices: النص المتوقع غير موجود'; end if;
  execute d;
end $$;
