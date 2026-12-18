-- pv_0095b: menu_admin يُرجع خطوة التقريب ('round') لمعاينة الأسعار في صفحة الأصناف
do $$
declare d text;
begin
  d := pg_get_functiondef('public.menu_admin(uuid)'::regprocedure);
  if position('''round''' in d) = 0 then
    d := replace(d, '''can_edit'', private.menu_can_edit(p_cafe),', '''can_edit'', private.menu_can_edit(p_cafe),' || chr(10) || '    ''round'', private.fx_step(p_cafe),');
    execute d;
  end if;
end $$;
