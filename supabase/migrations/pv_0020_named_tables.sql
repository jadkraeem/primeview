-- =========================================================
-- pv_0020: الطاولات بأسماء، وإيقاف طاولة
-- - عدد الطاولات يبقى في order_settings.tables؛ هذا الجدول يحفظ فقط الاسم والإيقاف لكل رقم.
-- - الاسم يرافق كل طلب ونداء من الخادم (table_label)، فيظهر في كل الشاشات والفواتير.
-- - الطاولة الموقوفة لا يُقبل منها طلب ولا نداء من الزبون. الموظفون غير ممنوعين
--   (حتى لا يفشل طلب محفوظ على الجهاز أثناء انقطاع الإنترنت عند إرساله).
-- =========================================================

create table if not exists public.cafe_tables (
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  no          integer not null check (no between 1 and 200),
  label       text check (label is null or char_length(label) between 1 and 40),
  active      boolean not null default true,
  updated_at  timestamptz not null default now(),
  primary key (cafe_id, no)
);
alter table public.cafe_tables enable row level security;
revoke all on public.cafe_tables from anon, authenticated;

-- اسم الطاولة (أو null)
create or replace function private.table_name(p_cafe uuid, p_no integer) returns text
language sql stable security definer set search_path = '' as $$
  select t.label from public.cafe_tables t where t.cafe_id = p_cafe and t.no = p_no;
$$;

-- هل الطاولة موقوفة؟
create or replace function private.table_off(p_cafe uuid, p_no integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select not t.active from public.cafe_tables t where t.cafe_id = p_cafe and t.no = p_no), false);
$$;

-- الطاولات التي لها اسم أو الموقوفة فقط (البقية «طاولة N» عادية)
create or replace function private.table_list(p_cafe uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('no', t.no, 'label', t.label, 'active', t.active) order by t.no), '[]'::jsonb)
    from public.cafe_tables t where t.cafe_id = p_cafe and (t.label is not null or not t.active);
$$;

-- حفظ أسماء الطاولات وإيقافها (المالك أو المدير). p_rows = [{no, label, active}]
create or replace function public.tables_save(p_cafe uuid, p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_r jsonb; v_no integer; v_label text; v_active boolean; v_old public.cafe_tables;
        v_n integer := 0; v_changes text[] := '{}';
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
    if char_length(v_label) > 40 then raise exception 'اسم الطاولة % طويل: 40 حرفاً على الأكثر', v_no; end if;
    v_active := coalesce((v_r->>'active')::boolean, true);
    select * into v_old from public.cafe_tables where cafe_id = p_cafe and no = v_no;
    if v_old.no is null and v_label is null and v_active then continue; end if;
    if v_old.no is not null and v_old.label is not distinct from v_label and v_old.active = v_active then continue; end if;
    insert into public.cafe_tables (cafe_id, no, label, active, updated_at)
    values (p_cafe, v_no, v_label, v_active, now())
    on conflict (cafe_id, no) do update set label = excluded.label, active = excluded.active, updated_at = now();
    v_n := v_n + 1;
    v_changes := v_changes || ('طاولة ' || v_no || coalesce(' «' || v_label || '»', ' بلا اسم')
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

-- ---------------------------------------------------------
-- نعدّل النص الحيّ للدوال (بعد pv_0014) بدل إعادة كتابتها، ونتأكد أن كل تبديل حدث.
-- ---------------------------------------------------------
do $mig$
declare v_def text; v_new text;
  -- الدالة، النص القديم، النص الجديد، علامة تدل أن التعديل تمّ سابقاً
  v_patches text[][] := array[
    ['private.order_json(bigint,boolean)',
     '''table'', o.table_no, ''name''',
     '''table'', o.table_no, ''table_label'', private.table_name(o.cafe_id, o.table_no), ''name''',
     'table_label'],
    ['public.calls_list(uuid)',
     '''table'', c.table_no, ''kind''',
     '''table'', c.table_no, ''table_label'', private.table_name(c.cafe_id, c.table_no), ''kind''',
     'table_label'],
    ['public.orders_board(uuid,text)',
     '''takeaway'', v_cfg.takeaway,',
     '''takeaway'', v_cfg.takeaway, ''table_list'', private.table_list(p_cafe),',
     'table_list'],
    ['public.public_menu(text)',
     '''tables'', case when v_orders then v_cfg.tables else 0 end,',
     '''tables'', case when v_orders then v_cfg.tables else 0 end, ''table_list'', case when v_orders then private.table_list(v_cafe.id) else ''[]''::jsonb end,',
     'table_list'],
    ['public.dashboard(uuid)',
     'table_no as "table", customer_name as name',
     'table_no as "table", private.table_name(p_cafe, table_no) as table_label, customer_name as name',
     'table_label'],
    ['public.public_place_order(text,text,integer,text,text,jsonb)',
     'if (select count(*) from public.orders where cafe_id = v_cafe and kind = ''table'' and',
     'if private.table_off(v_cafe, p_table) then raise exception ''هذه الطاولة موقوفة حالياً. اطلب من الكاشير مباشرة''; end if;
    if (select count(*) from public.orders where cafe_id = v_cafe and kind = ''table'' and',
     'table_off'],
    ['public.public_call(text,integer,text)',
     'between 1 and (private.order_cfg(v_cafe)).tables then',
     'between 1 and (private.order_cfg(v_cafe)).tables or private.table_off(v_cafe, p_table) then',
     'table_off'],
    ['public.public_calls(text,integer)',
     'between 1 and (private.order_cfg(v_cafe)).tables then',
     'between 1 and (private.order_cfg(v_cafe)).tables or private.table_off(v_cafe, p_table) then',
     'table_off']
  ];
  i integer;
begin
  for i in 1 .. array_length(v_patches, 1) loop
    v_def := pg_get_functiondef(v_patches[i][1]::regprocedure);
    if position(v_patches[i][4] in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, v_patches[i][2], ''))) / length(v_patches[i][2]) <> 1 then
      raise exception 'pv_0020: % لم يتطابق النص المتوقع', v_patches[i][1];
    end if;
    v_new := replace(v_def, v_patches[i][2], v_patches[i][3]);
    execute v_new;
  end loop;
end;
$mig$;

revoke all on function private.table_name(uuid, integer), private.table_off(uuid, integer), private.table_list(uuid)
  from public, anon, authenticated;
revoke all on function public.tables_save(uuid, jsonb) from public, anon;
grant execute on function public.tables_save(uuid, jsonb) to authenticated;
