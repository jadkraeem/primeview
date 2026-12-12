-- pv_0054: مكان الطلب في الإشعار حسب نوع النشاط («سفري» و«كاونتر» للمقهى والمطعم فقط)
create or replace function private.push_place(p_cafe uuid, p_kind text, p_table integer)
 returns text language sql stable security definer set search_path to ''
as $f$
  select case p_kind
    when 'table' then 'طاولة ' || p_table || coalesce(' — ' || nullif(private.table_name(p_cafe, p_table), ''), '')
    when 'takeaway' then case (select kind from public.cafes where id = p_cafe)
      when 'cafe' then 'سفري' when 'restaurant' then 'سفري' when 'flowers' then 'استلام أو توصيل' when 'warehouse' then 'تسليم خارجي' when 'school' then 'عن بُعد' else 'استلام' end
    else case (select kind from public.cafes where id = p_cafe)
      when 'shop' then 'في المحل' when 'flowers' then 'في المحل' when 'warehouse' then 'في المستودع' when 'school' then 'في الإدارة' else 'كاونتر' end
  end;
$f$;
