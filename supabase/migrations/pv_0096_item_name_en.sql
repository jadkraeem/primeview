-- pv_0096: الاسم الإنكليزي للصنف (اختياري) — يُحفظ من «إدارة الأصناف» ويظهر في منيو الزبائن تحت الاسم العربي.
-- التعديل على الدوال الثلاث استبدال نصّي محدد، ويفشل التحديث كله إن لم يجد النص المتوقع.

alter table public.menu_items add column if not exists name_en text not null default ''
  check (char_length(name_en) <= 80);

do $$
declare d text; o text;
begin
  -- 1) menu_save_item: يقبل name_en (إن أُرسل) ويتحقق منه
  d := pg_get_functiondef('public.menu_save_item(uuid,jsonb)'::regprocedure); o := d;
  d := replace(d, 'v_has_out boolean := p_item ? ''price_out'';',
                  'v_has_out boolean := p_item ? ''price_out''; v_en text := btrim(coalesce(p_item ->> ''name_en'', ''''));');
  d := replace(d, '  if char_length(v_desc) > 300 then',
                  '  if char_length(v_en) > 80 or v_en ~ ''[<>{}]'' then raise exception ''الاسم الإنكليزي غير صالح (80 حرفاً كحد أعلى)''; end if;' || chr(10) || '  if char_length(v_desc) > 300 then');
  d := replace(d, '(cafe_id, category_id, name, description,', '(cafe_id, category_id, name, name_en, description,');
  d := replace(d, 'values (p_cafe, v_cat, v_name, v_desc,', 'values (p_cafe, v_cat, v_name, v_en, v_desc,');
  d := replace(d, 'name = v_name, description = v_desc,', 'name = v_name, name_en = case when p_item ? ''name_en'' then v_en else name_en end, description = v_desc,');
  if (length(d) - length(o)) < 200 or position('v_en, v_desc' in d) = 0 or position('name_en = case' in d) = 0 then raise exception 'menu_save_item: النص المتوقع غير موجود'; end if;
  execute d;

  -- 2) menu_admin: يُرجع name_en
  d := pg_get_functiondef('public.menu_admin(uuid)'::regprocedure); o := d;
  d := replace(d, '''name'', m.name,', '''name'', m.name, ''name_en'', m.name_en,');
  if d = o then raise exception 'menu_admin: النص المتوقع غير موجود'; end if;
  execute d;

  -- 3) public_menu: يُرجع en للزبون (فارغ = لا شيء)
  d := pg_get_functiondef('public.public_menu(text)'::regprocedure); o := d;
  d := replace(d, '''name'', i.name, ''description''', '''name'', i.name, ''en'', nullif(i.name_en, ''''), ''description''');
  if d = o then raise exception 'public_menu: النص المتوقع غير موجود'; end if;
  execute d;
end $$;
