-- pv_0091: ضبط سعر السفري والكاونتر دفعة واحدة لكل الأصناف أو لقسم واحد (برايم كاش ← إدارة الأصناف).
-- p_mode: 'pct'    = سعر الطاولة مع خصم نسبة (p_value بين -100 و 90؛ السالب زيادة)
--         'amount' = سعر الطاولة ناقص مبلغ ثابت بالعملة (p_value > 0؛ يُتخطّى الصنف إن صار سعره صفراً أو أقل)
--         'clear'  = إلغاء سعر السفري فيُباع بسعر الطاولة
-- p_round: تقريب سعر الليرة (1، 5، 10، 25، 50، 100، 250، 500، 1000). الأصناف المسعّرة بالدولار
-- يُحسب لها سعر سفري بالدولار ويتبع سعر الصرف كما في menu_item_usd.
create or replace function public.menu_bulk_price_out(p_cafe uuid, p_category bigint, p_mode text, p_value numeric, p_round integer)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_rate numeric; r record; v_new integer; v_usd_out numeric;
  v_changed integer := 0; v_usd integer := 0; v_skipped integer := 0;
begin
  perform private.menu_assert_edit(p_cafe);
  if p_mode not in ('pct', 'amount', 'clear') then raise exception 'طريقة غير معروفة'; end if;
  if p_mode = 'pct' and (p_value is null or p_value < -100 or p_value > 90 or p_value = 0) then raise exception 'النسبة بين 1 و90 للخصم، أو بين -1 و-100 للزيادة'; end if;
  if p_mode = 'amount' and (p_value is null or p_value <= 0 or p_value > 1000000000) then raise exception 'اكتب المبلغ بالأرقام، أكبر من صفر'; end if;
  if p_round is null or p_round not in (1, 5, 10, 25, 50, 100, 250, 500, 1000) then raise exception 'التقريب غير صالح'; end if;
  if p_category is not null and not exists (select 1 from public.menu_categories where id = p_category and cafe_id = p_cafe) then raise exception 'القسم غير موجود'; end if;
  select f.usd_rate into v_rate from public.fx_settings f where f.cafe_id = p_cafe;

  for r in
    select i.id, i.price, i.price_out, u.usd, u.usd_out
      from public.menu_items i
      left join public.item_usd u on u.item_id = i.id and u.usd is not null
     where i.cafe_id = p_cafe and (p_category is null or i.category_id = p_category)
     for update of i
  loop
    if p_mode = 'clear' then
      if r.usd_out is not null then update public.item_usd set usd_out = null, updated_at = now() where item_id = r.id; end if;
      if r.price_out is not null then update public.menu_items set price_out = null, updated_at = now() where id = r.id; v_changed := v_changed + 1; end if;
      continue;
    end if;

    if r.usd is not null and v_rate is not null then
      -- صنف مسعّر بالدولار: سعر سفري بالدولار يتحدّث مع سعر الصرف
      v_usd_out := round(case when p_mode = 'pct' then r.usd * (1 - p_value / 100) else r.usd - p_value / v_rate end, 2);
      if v_usd_out <= 0 then v_skipped := v_skipped + 1; continue; end if;
      update public.item_usd set usd_out = v_usd_out, updated_at = now() where item_id = r.id;
      v_new := private.syp_from_usd(v_usd_out, v_rate);
      v_usd := v_usd + 1;
    else
      v_new := (round((case when p_mode = 'pct' then r.price * (1 - p_value / 100) else r.price - p_value end) / p_round) * p_round)::integer;
      if v_new <= 0 then v_skipped := v_skipped + 1; continue; end if;
    end if;
    v_new := least(v_new, 1000000000);
    if v_new is distinct from r.price_out then
      update public.menu_items set price_out = v_new, updated_at = now() where id = r.id;
      v_changed := v_changed + 1;
    end if;
  end loop;

  if v_changed > 0 then perform private.menu_ping(p_cafe); end if;
  return jsonb_build_object('changed', v_changed, 'usd', v_usd, 'skipped', v_skipped);
end;
$function$;

revoke all on function public.menu_bulk_price_out(uuid, bigint, text, numeric, integer) from public, anon;
grant execute on function public.menu_bulk_price_out(uuid, bigint, text, numeric, integer) to authenticated;
