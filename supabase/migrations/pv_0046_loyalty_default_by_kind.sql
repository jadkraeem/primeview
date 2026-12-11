-- بطاقة الولاء: المكافأة الافتراضية تتبع نوع النشاط (محل الورد «وردة هدية» لا «مشروب مجاني»).
-- لا تغيّر أي إعداد حفظه المالك؛ تؤثر فقط حين لا يوجد صف إعدادات.
create or replace function private.loy_cfg(p_cafe uuid)
returns public.loyalty_settings
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select s from public.loyalty_settings s where s.cafe_id = p_cafe),
    row(p_cafe, 8,
      case (select c.kind from public.cafes c where c.id = p_cafe)
        when 'flowers'    then 'وردة هدية'
        when 'shop'       then 'خصم 20% على مشترياتك'
        when 'restaurant' then 'وجبة مجانية'
        else 'مشروب مجاني' end,
      0, now())::public.loyalty_settings);
$$;

create or replace function public.loyalty_settings_save(p_cafe uuid, p_needed integer, p_reward text, p_min_total bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.loy_assert(p_cafe, true);
  if coalesce(p_needed, 0) not between 3 and 20 then raise exception 'عدد الأختام من 3 إلى 20'; end if;
  if char_length(btrim(coalesce(p_reward, ''))) not between 2 and 60 then raise exception 'اكتب المكافأة'; end if;
  if coalesce(p_min_total, -1) not between 0 and 10000000 then raise exception 'أقل قيمة للطلب غير صالحة'; end if;
  insert into public.loyalty_settings (cafe_id, needed, reward, min_total, updated_at)
  values (p_cafe, p_needed, btrim(p_reward), p_min_total, now())
  on conflict (cafe_id) do update set needed = excluded.needed, reward = excluded.reward, min_total = excluded.min_total, updated_at = now();
  perform private.orders_ping(p_cafe, null, null);
end;
$$;
