-- pv_0095: تقريب أسعار المنيو لأقرب 5 أو 10 (إعداد لكل محل)
-- price_round = خطوة التقريب: للأصناف المربوطة بالدولار (للأعلى كما كان) وللأصناف بالليرة (لأقرب رقم).

alter table public.fx_settings add column if not exists price_round int not null default 5
  check (price_round in (5, 10));

-- الخطوة الحالية للمحل (5 إن لم تُحدَّد)
create or replace function private.fx_step(p_cafe uuid)
returns int language sql stable security definer set search_path to '' as $$
  select coalesce((select f.price_round from public.fx_settings f where f.cafe_id = p_cafe), 5)
$$;
revoke all on function private.fx_step(uuid) from public, anon, authenticated;

-- نفس الحساب السابق مع خطوة متغيّرة
create or replace function private.syp_from_usd(p_usd numeric, p_rate numeric, p_step int)
returns integer language sql immutable set search_path to '' as $$
  select case when p_usd is null or p_rate is null then null
              else least((ceil(round(p_usd * p_rate / p_step, 6)) * p_step)::bigint, 1000000000)::integer end;
$$;
revoke all on function private.syp_from_usd(numeric, numeric, int) from public, anon, authenticated;

-- الدوال الأربع التي تحسب سعر الليرة من الدولار تمرّر الآن خطوة المحل.
-- (استبدال نصّي لاستدعاء syp_from_usd فقط داخل تعريفها، دون تغيير أي منطق آخر)
do $$
declare f text; d text;
begin
  foreach f in array array[
    'public.menu_item_usd(uuid, bigint, numeric)',
    'public.menu_item_usd(uuid, bigint, numeric, numeric)',
    'public.fx_save(uuid, numeric, jsonb)',
    'public.menu_bulk_price_out(uuid, bigint, text, numeric, integer)'] loop
    d := pg_get_functiondef(f::regprocedure);
    d := regexp_replace(d, 'private\.syp_from_usd\(([^()]*)\)', 'private.syp_from_usd(\1, private.fx_step(p_cafe))', 'g');
    execute d;
  end loop;
end $$;

-- لوحة سعر الدولار تقرأ الخطوة أيضاً
create or replace function public.fx_admin(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  perform private.fx_assert(p_cafe);
  return jsonb_build_object(
    'rate', (select f.usd_rate from public.fx_settings f where f.cafe_id = p_cafe),
    'updated_at', (select f.updated_at from public.fx_settings f where f.cafe_id = p_cafe),
    'currency', coalesce((select f.menu_currency from public.fx_settings f where f.cafe_id = p_cafe), 'SYP'),
    'round', private.fx_step(p_cafe),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'category', c.name, 'price', i.price, 'usd', u.usd)
                                         order by c.sort, c.id, i.sort, i.id)
                         from public.menu_items i join public.menu_categories c on c.id = i.category_id
                         left join public.item_usd u on u.item_id = i.id
                        where i.cafe_id = p_cafe), '[]'::jsonb));
end;
$$;

-- الخطوة الحالية لمن يعدّل الأصناف (للمعاينة في الواجهة)
create or replace function public.menu_round_step(p_cafe uuid)
returns int language plpgsql stable security definer set search_path to '' as $$
begin
  perform private.menu_assert_edit(p_cafe);
  return private.fx_step(p_cafe);
end;
$$;
revoke all on function public.menu_round_step(uuid) from public, anon;
grant execute on function public.menu_round_step(uuid) to authenticated;

-- يحفظ الخطوة ويقرّب كل أسعار المنيو (الطاولة والسفري) دفعة واحدة
create or replace function public.menu_round_prices(p_cafe uuid, p_step int)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_rate numeric; v_count int;
begin
  perform private.menu_assert_edit(p_cafe);
  if p_step is null or p_step not in (5, 10) then raise exception 'التقريب لأقرب 5 أو 10 فقط'; end if;
  insert into public.fx_settings (cafe_id, price_round, updated_at) values (p_cafe, p_step, now())
  on conflict (cafe_id) do update set price_round = excluded.price_round;
  select f.usd_rate into v_rate from public.fx_settings f where f.cafe_id = p_cafe;

  with calc as (
    select i.id,
           case when u.usd is not null and v_rate is not null then private.syp_from_usd(u.usd, v_rate, p_step)
                when i.price > 0 then greatest(p_step, round(i.price::numeric / p_step) * p_step)::integer
                else i.price end as np,
           case when u.usd is not null and u.usd_out is not null and v_rate is not null then private.syp_from_usd(u.usd_out, v_rate, p_step)
                when i.price_out > 0 then greatest(p_step, round(i.price_out::numeric / p_step) * p_step)::integer
                else i.price_out end as npo
      from public.menu_items i left join public.item_usd u on u.item_id = i.id
     where i.cafe_id = p_cafe
  )
  update public.menu_items i set price = c.np, price_out = c.npo, updated_at = now()
    from calc c
   where c.id = i.id and (i.price is distinct from c.np or i.price_out is distinct from c.npo);
  get diagnostics v_count = row_count;

  perform private.audit(p_cafe, 'الأصناف', 'تقريب الأسعار', format('لأقرب %s · تغيّر سعر %s صنف', p_step, v_count));
  if v_count > 0 then perform private.menu_ping(p_cafe); end if;
  return jsonb_build_object('changed', v_count, 'step', p_step);
end;
$$;
revoke all on function public.menu_round_prices(uuid, int) from public, anon;
grant execute on function public.menu_round_prices(uuid, int) to authenticated;
