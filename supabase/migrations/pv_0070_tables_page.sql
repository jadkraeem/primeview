-- pv_0070: صفحة «الطاولات ورموز QR» المستقلة عن إدارة المنيو.
-- - اسم الطاولة بالأحرف والأرقام (مثل A1 أو VIP2 أو شرفة3)، فريد في النشاط، وهو ما يظهر في كل مكان: «طاولة A1».
--   رقم الطاولة الداخلي ثابت (رابط QR ‎&t=رقم)، فلا تتغيّر الرموز المطبوعة عند تغيير الاسم.
-- - table_add: إضافة طاولة جديدة باسمها، ويُولَّد رمزها فوراً في الواجهة.
-- - tables_admin: كل الطاولات (حتى لو كان استقبال الطلبات متوقفاً).

-- اسم الطاولة: من حرف إلى 12، أحرف عربية أو إنجليزية وأرقام ومسافة وشرطة
create or replace function private.table_label_ok(p_label text)
returns boolean language sql immutable set search_path = '' as $$
  select p_label ~ '^[A-Za-z0-9ء-ي٠-٩][A-Za-z0-9ء-ي٠-٩ -]{0,11}$';
$$;

create or replace function public.tables_admin(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_n integer;
begin
  perform private.orders_assert_staff(p_cafe, false);
  v_n := coalesce((private.order_cfg(p_cafe)).tables, 0);
  return jsonb_build_object(
    'tables', v_n,
    'can_edit', coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('no', g, 'label', t.label, 'active', coalesce(t.active, true)) order by g)
                        from generate_series(1, v_n) g left join public.cafe_tables t on t.cafe_id = p_cafe and t.no = g), '[]'::jsonb));
end;
$$;

create or replace function public.table_add(p_cafe uuid, p_label text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_label text := nullif(btrim(regexp_replace(coalesce(p_label, ''), '\s+', ' ', 'g')), ''); v_no integer;
begin
  perform private.orders_assert_staff(p_cafe, true);
  if not coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false) then raise exception 'إضافة الطاولات للمالك أو المدير فقط'; end if;
  if v_label is null or not private.table_label_ok(v_label) then
    raise exception 'اسم الطاولة من حرف إلى 12: أحرف وأرقام فقط، مثل A1 أو VIP2';
  end if;
  v_no := coalesce((private.order_cfg(p_cafe)).tables, 0) + 1;
  if v_no > 200 then raise exception 'الحد الأعلى 200 طاولة'; end if;
  if exists (select 1 from public.cafe_tables t where t.cafe_id = p_cafe and t.no < v_no and lower(t.label) = lower(v_label)) then
    raise exception 'يوجد طاولة بالاسم «%». اختر اسماً آخر', v_label;
  end if;
  insert into public.order_settings (cafe_id, tables, updated_at) values (p_cafe, v_no, now())
  on conflict (cafe_id) do update set tables = v_no, updated_at = now();
  insert into public.cafe_tables (cafe_id, no, label, active, updated_at) values (p_cafe, v_no, v_label, true, now())
  on conflict (cafe_id, no) do update set label = excluded.label, active = true, updated_at = now();
  perform private.audit(p_cafe, 'الطاولات', 'إضافة طاولة', 'طاولة «' || v_label || '» (الرقم الداخلي ' || v_no || ')');
  perform private.menu_ping(p_cafe);
  perform private.orders_ping(p_cafe, null, null);
  return v_no;
end;
$$;

create or replace function public.tables_save(p_cafe uuid, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_r jsonb; v_no integer; v_label text; v_active boolean; v_old public.cafe_tables;
        v_n integer := 0; v_changes text[] := '{}'; v_seen text[] := '{}';
begin
  perform private.orders_assert_staff(p_cafe, true);
  if not coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false) then
    raise exception 'تسمية الطاولات للمالك أو المدير فقط';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then
    raise exception 'بيانات الطاولات غير صالحة';
  end if;
  for v_r in select e from jsonb_array_elements(p_rows) e loop
    if jsonb_typeof(v_r) <> 'object' or coalesce(v_r->>'no', '') !~ '^\d{1,3}$' then raise exception 'رقم طاولة غير صالح'; end if;
    v_no := (v_r->>'no')::integer;
    if v_no not between 1 and 200 then raise exception 'رقم طاولة غير صالح'; end if;
    v_label := nullif(btrim(regexp_replace(coalesce(v_r->>'label', ''), '\s+', ' ', 'g')), '');
    if v_label is not null and not private.table_label_ok(v_label) then
      raise exception 'اسم الطاولة «%» غير صالح: من حرف إلى 12، أحرف وأرقام فقط', v_label;
    end if;
    if v_label is not null then
      if lower(v_label) = any (v_seen) or exists (select 1 from public.cafe_tables t where t.cafe_id = p_cafe and t.no <> v_no and lower(t.label) = lower(v_label)
           and not exists (select 1 from jsonb_array_elements(p_rows) x where (x->>'no')::integer = t.no)) then
        raise exception 'الاسم «%» مستعمل لطاولة أخرى', v_label;
      end if;
      v_seen := v_seen || lower(v_label);
    end if;
    v_active := coalesce((v_r->>'active')::boolean, true);
    select * into v_old from public.cafe_tables where cafe_id = p_cafe and no = v_no;
    if v_old.no is null and v_label is null and v_active then continue; end if;
    if v_old.no is not null and v_old.label is not distinct from v_label and v_old.active = v_active then continue; end if;
    insert into public.cafe_tables (cafe_id, no, label, active, updated_at)
    values (p_cafe, v_no, v_label, v_active, now())
    on conflict (cafe_id, no) do update set label = excluded.label, active = excluded.active, updated_at = now();
    v_n := v_n + 1;
    v_changes := v_changes || ('طاولة ' || coalesce('«' || v_label || '»', v_no::text)
                               || case when not v_active then ' (موقوفة)' when v_old.active = false then ' (أُعيد تشغيلها)' else '' end);
  end loop;
  if v_n > 0 then
    perform private.audit(p_cafe, 'تسمية الطاولات', 'الطاولات', array_to_string(v_changes[1:20], '، '));
    perform private.menu_ping(p_cafe);
    perform private.orders_ping(p_cafe, null, null);
  end if;
  return v_n;
end;
$$;

-- نص الإشعار: «طاولة A1» (الاسم إن وُجد، وإلا الرقم)
create or replace function private.push_place(p_cafe uuid, p_kind text, p_table integer)
returns text language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'table' then 'طاولة ' || coalesce(nullif(private.table_name(p_cafe, p_table), ''), p_table::text)
    when 'takeaway' then case (select kind from public.cafes where id = p_cafe)
      when 'cafe' then 'سفري' when 'restaurant' then 'سفري' when 'flowers' then 'استلام أو توصيل' when 'warehouse' then 'تسليم خارجي' when 'school' then 'عن بُعد' when 'pharmacy' then 'استلام أو توصيل' when 'library' then 'استلام أو توصيل' else 'استلام' end
    else case (select kind from public.cafes where id = p_cafe)
      when 'shop' then 'في المحل' when 'flowers' then 'في المحل' when 'warehouse' then 'في المستودع' when 'school' then 'في الإدارة' when 'pharmacy' then 'في الصيدلية' when 'library' then 'في المكتبة' else 'كاونتر' end
  end;
$$;

revoke all on function public.tables_admin(uuid) from public, anon;
revoke all on function public.table_add(uuid, text) from public, anon;
grant execute on function public.tables_admin(uuid) to authenticated;
grant execute on function public.table_add(uuid, text) to authenticated;
