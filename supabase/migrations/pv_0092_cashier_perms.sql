-- pv_0092: صفحة «الصلاحيات» — المالك يفتح للكاشير عمليات كانت للمالك والمدير فقط.
-- التخزين: private.cashier_perms (مفتاح لكل صلاحية). الخصم وتغيير السعر يبقى في order_settings.cashier_price ويُعرض كمفتاح 'price'.
-- القفل الحقيقي هنا: كل فحص «مالك أو مدير» في العمليات المعنية صار private.perm_ok(المقهى، الدور، المفتاح).

create table if not exists private.cashier_perms (
  cafe_id uuid primary key references public.cafes(id) on delete cascade,
  perms text[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid
);
revoke all on private.cashier_perms from public, anon, authenticated;

-- المفاتيح المسموحة (أي مفتاح آخر يُرفض عند الحفظ)
create or replace function private.perm_keys()
returns text[] language sql immutable set search_path to '' as $$
  select array['menu','orders','expenses','reports','inventory','suppliers','credit','loyalty','tables','schedule','wifi','print','audit']::text[];
$$;

-- المالك والمدير: نعم دائماً. الكاشير: إن فتح له المالك المفتاح. غير ذلك: لا (ومنه الدور الفارغ).
create or replace function private.perm_ok(p_cafe uuid, p_role public.cafe_role, p_perm text)
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(p_role in ('owner', 'manager'), false)
      or (p_role = 'cashier' and exists (select 1 from private.cashier_perms c where c.cafe_id = p_cafe and p_perm = any(c.perms)));
$$;

-- صلاحيات الكاشير كما يراها التطبيق (مع 'price' من إعدادات الطلبات)
create or replace function private.cashier_perm_list(p_cafe uuid)
returns text[] language sql stable security definer set search_path to '' as $$
  select coalesce((select perms from private.cashier_perms where cafe_id = p_cafe), '{}')
      || case when coalesce((select cashier_price from public.order_settings where cafe_id = p_cafe), false) then array['price'] else '{}'::text[] end;
$$;

create or replace function public.perms_get(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'الصلاحيات لصاحب الحساب فقط'; end if;
  return jsonb_build_object('perms', to_jsonb(private.cashier_perm_list(p_cafe)),
    'cashiers', (select count(*) from public.cafe_members where cafe_id = p_cafe and role = 'cashier'));
end $$;

create or replace function public.perms_save(p_cafe uuid, p_perms text[])
returns void language plpgsql security definer set search_path to '' as $$
declare v_old text[]; v_new text[]; v_price boolean; v_cfg public.order_settings;
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'الصلاحيات لصاحب الحساب فقط'; end if;
  if p_perms is null or cardinality(p_perms) > 20 then raise exception 'قائمة الصلاحيات غير صالحة'; end if;
  if exists (select 1 from unnest(p_perms) k where k <> 'price' and not (k = any(private.perm_keys()))) then raise exception 'صلاحية غير معروفة'; end if;
  v_old := private.cashier_perm_list(p_cafe);
  v_price := 'price' = any(p_perms);
  v_new := array(select distinct k from unnest(p_perms) k where k <> 'price' order by 1);
  insert into private.cashier_perms (cafe_id, perms, updated_at, updated_by) values (p_cafe, v_new, now(), auth.uid())
  on conflict (cafe_id) do update set perms = excluded.perms, updated_at = now(), updated_by = auth.uid();
  v_cfg := private.order_cfg(p_cafe);
  if v_cfg.cashier_price is distinct from v_price then
    insert into public.order_settings (cafe_id, tables, accepting, takeaway, cashier_price, updated_at)
    values (p_cafe, v_cfg.tables, v_cfg.accepting, v_cfg.takeaway, v_price, now())
    on conflict (cafe_id) do update set cashier_price = excluded.cashier_price, updated_at = now();
  end if;
  if array(select unnest(v_old) order by 1) is distinct from array(select distinct k from unnest(p_perms) k order by 1) then
    perform private.audit(p_cafe, 'إعدادات', 'صلاحيات الكاشير', coalesce(nullif(array_to_string(array(select distinct k from unnest(p_perms) k order by 1), '، '), ''), 'لا شيء'));
  end if;
end $$;

revoke all on function public.perms_get(uuid), public.perms_save(uuid, text[]) from public, anon;
grant execute on function public.perms_get(uuid), public.perms_save(uuid, text[]) to authenticated;
revoke all on function private.perm_ok(uuid, public.cafe_role, text), private.cashier_perm_list(uuid), private.perm_keys() from public, anon, authenticated;

-- تعديل الفحوص داخل الدوال: استبدال نصي مع التأكد من وجود النص القديم (لا تُعدَّل دالة لم تُفحص)
do $mig$
declare
  r record; d text;
  edits constant jsonb := jsonb_build_array(
    -- [الدالة، النص القديم، النص الجديد]
    jsonb_build_array('private.pc_assert(uuid,text,boolean)', 'if p_boss and r not in (''owner'', ''manager'') then', 'if p_boss and not private.perm_ok(p_cafe, r, p_module) then'),
    jsonb_build_array('private.inv_assert(uuid,boolean)', 'if p_boss and v_role not in (''owner'', ''manager'') then', 'if p_boss and not private.perm_ok(p_cafe, v_role, ''inventory'') then'),
    jsonb_build_array('public.inv_admin(uuid)', 'v_boss boolean := v_role in (''owner'', ''manager'');', 'v_boss boolean := private.perm_ok(p_cafe, v_role, ''inventory'');'),
    jsonb_build_array('private.loy_assert(uuid,boolean)', 'if p_boss and v_role not in (''owner'', ''manager'') then', 'if p_boss and not private.perm_ok(p_cafe, v_role, ''loyalty'') then'),
    jsonb_build_array('public.loyalty_admin(uuid)', 'v_boss boolean := v_role in (''owner'', ''manager'');', 'v_boss boolean := private.perm_ok(p_cafe, v_role, ''loyalty'');'),
    jsonb_build_array('public.loyalty_attach(uuid,bigint,bigint)', 'v_role not in (''owner'', ''manager'') and v_o.loyalty_stamped', 'not private.perm_ok(p_cafe, v_role, ''loyalty'') and v_o.loyalty_stamped'),
    jsonb_build_array('private.wifi_assert(uuid,boolean)', 'if p_edit and v_role not in (''owner'', ''manager'') then', 'if p_edit and not private.perm_ok(p_cafe, v_role, ''wifi'') then'),
    jsonb_build_array('public.wifi_admin(uuid)', '''can_edit'', private.member_role(p_cafe) in (''owner'', ''manager''))', '''can_edit'', private.perm_ok(p_cafe, private.member_role(p_cafe), ''wifi''))'),
    jsonb_build_array('private.menu_assert_edit(uuid)', 'coalesce(private.member_role(p_cafe) in (''owner'', ''manager''), false)', 'private.perm_ok(p_cafe, private.member_role(p_cafe), ''menu'')'),
    jsonb_build_array('private.menu_can_edit(uuid)', 'coalesce(private.member_role(p_cafe) in (''owner'', ''manager''), false)', 'private.perm_ok(p_cafe, private.member_role(p_cafe), ''menu'')'),
    jsonb_build_array('public.audit_list(uuid,date,date)', 'v_role not in (''owner'', ''manager'')', 'not private.perm_ok(p_cafe, v_role, ''audit'')'),
    jsonb_build_array('public.dashboard(uuid)', 'if v_role not in (''owner'', ''manager'') then', 'if not private.perm_ok(p_cafe, v_role, ''reports'') then'),
    jsonb_build_array('public.report(uuid,date,date)', 'if private.acc_assert(p_cafe) not in (''owner'', ''manager'') then', 'if not private.perm_ok(p_cafe, private.acc_assert(p_cafe), ''reports'') then'),
    jsonb_build_array('public.report_items(uuid,date,date)', 'if private.acc_assert(p_cafe) not in (''owner'', ''manager'') then', 'if not private.perm_ok(p_cafe, private.acc_assert(p_cafe), ''reports'') then'),
    jsonb_build_array('public.shifts_list(uuid,integer)', 'if private.acc_assert(p_cafe) not in (''owner'', ''manager'') then', 'if not private.perm_ok(p_cafe, private.acc_assert(p_cafe), ''reports'') then'),
    jsonb_build_array('public.expense_edit(uuid,bigint,bigint,text,text)', 'v_role not in (''owner'', ''manager'') and not private.expense_direct(v_e)', 'not private.perm_ok(p_cafe, v_role, ''expenses'') and not private.expense_direct(v_e)'),
    jsonb_build_array('public.expense_delete(uuid,bigint)', 'v_role not in (''owner'', ''manager'') and not private.expense_direct(v_e)', 'not private.perm_ok(p_cafe, v_role, ''expenses'') and not private.expense_direct(v_e)'),
    jsonb_build_array('public.order_edit(uuid,bigint,jsonb,text)', 'if v_role not in (''owner'', ''manager'') and not private.order_direct(v_o) then', 'if not private.perm_ok(p_cafe, v_role, ''orders'') and not private.order_direct(v_o) then'),
    jsonb_build_array('public.order_unpay(uuid,bigint)', 'if private.acc_assert(p_cafe) not in (''owner'', ''manager'') then', 'if not private.perm_ok(p_cafe, private.acc_assert(p_cafe), ''orders'') then'),
    jsonb_build_array('private.order_status_core(uuid,bigint,text,text,public.cafe_role)', 'v_boss boolean := p_role in (''owner'', ''manager'');', 'v_boss boolean := private.perm_ok(p_cafe, p_role, ''orders'');'),
    jsonb_build_array('public.table_add(uuid,text)', 'coalesce(private.member_role(p_cafe) in (''owner'', ''manager''), false)', 'private.perm_ok(p_cafe, private.member_role(p_cafe), ''tables'')'),
    jsonb_build_array('public.tables_save(uuid,jsonb)', 'coalesce(private.member_role(p_cafe) in (''owner'', ''manager''), false)', 'private.perm_ok(p_cafe, private.member_role(p_cafe), ''tables'')'),
    jsonb_build_array('public.tables_admin(uuid)', 'coalesce(private.member_role(p_cafe) in (''owner'', ''manager''), false)', 'private.perm_ok(p_cafe, private.member_role(p_cafe), ''tables'')'),
    jsonb_build_array('public.order_settings_save(uuid,integer,boolean,boolean)', 'coalesce(private.member_role(p_cafe) in (''owner'', ''manager''), false)', 'private.perm_ok(p_cafe, private.member_role(p_cafe), ''tables'')'),
    jsonb_build_array('public.print_settings_save(uuid,jsonb)', 'if v_role not in (''owner'', ''manager'') then', 'if not private.perm_ok(p_cafe, v_role, ''print'') then')
  );
  e jsonb;
begin
  for e in select * from jsonb_array_elements(edits) loop
    d := pg_get_functiondef((e->>0)::regprocedure);
    if position(e->>1 in d) = 0 then raise exception 'pv_0092: النص غير موجود في %: %', e->>0, e->>1; end if;
    execute replace(d, e->>1, e->>2);
  end loop;
  -- دوال المواعيد: كل فحص «مالك أو مدير» فيها صار صلاحية 'schedule'
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('schedule_block_add','schedule_block_delete','schedule_get','schedule_reserve_phone_save','schedule_reserve_save','schedule_save','schedule_settings_save') loop
    d := pg_get_functiondef(r.oid);
    if position('coalesce(private.member_role(p_cafe) in (''owner'', ''manager''), false)' in d) = 0 then raise exception 'pv_0092: نص المواعيد غير موجود في %', r.oid::regprocedure; end if;
    execute replace(d, 'coalesce(private.member_role(p_cafe) in (''owner'', ''manager''), false)', 'private.perm_ok(p_cafe, private.member_role(p_cafe), ''schedule'')');
  end loop;
end $mig$;

-- my_cafes: صلاحيات الكاشير ضمن بيانات الحساب (للواجهة فقط؛ القفل في الدوال)
do $mig$
declare d text := pg_get_functiondef('public.my_cafes()'::regprocedure);
  o text := '''external'', private.team_external(c.id)';
begin
  if position(o in d) = 0 then raise exception 'pv_0092: my_cafes تغيّرت'; end if;
  execute replace(d, o, o || E',\n      ''perms'', case when m.role = ''cashier'' then to_jsonb(private.cashier_perm_list(c.id)) end');
end $mig$;
