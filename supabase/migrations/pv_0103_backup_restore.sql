-- استرجاع النسخة الاحتياطية (للمالك فقط).
-- الفكرة: ما ليس في الملف يُحذف، والموجود يُحدَّث، والناقص يُضاف، في عملية واحدة: إما كلها أو لا شيء.
-- قبل كل استرجاع تُحفظ نسخة كاملة من الوضع الحالي على الخادم (آخر 3 نسخ) للتراجع.
-- لا يمسّ: الاسم والشعار، الاشتراك، الحسابات والصلاحيات، الدوام، سجل الطباعة، سجل التتبع.

create table if not exists private.restore_points (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id) on delete cascade,
  at timestamptz not null default now(),
  by_name text not null default '',
  counts jsonb not null,
  data jsonb not null
);
create index if not exists restore_points_cafe_idx on private.restore_points (cafe_id, id desc);
alter table private.restore_points enable row level security;
revoke all on private.restore_points from anon, authenticated;

-- الجداول المشمولة: الأصل قبل الفرع
create or replace function private.restore_tables() returns text[] language sql immutable set search_path to '' as $$
  select array['menu_categories', 'menu_items', 'item_usd', 'fx_settings', 'offers', 'cafe_events', 'menu_style',
    'order_settings', 'call_settings', 'cafe_tables', 'wifi_settings', 'biz_hours', 'biz_blocks', 'table_reservations',
    'loyalty_settings', 'loyalty_wheel', 'loyalty_cards', 'shifts', 'orders', 'order_lines', 'expenses',
    'employees', 'salary_payments', 'inv_materials', 'inv_recipes', 'inv_moves', 'loyalty_moves',
    'pc_customers', 'pc_ledger', 'pc_suppliers', 'pc_supplier_moves', 'pc_preorders', 'pc_students', 'pc_fee_payments', 'drawer_moves'] $$;

-- شرط «صف من هذا النشاط» (أسطر الطلبات تتبع الطلب)
create or replace function private.restore_scope(p_table text) returns text language sql immutable set search_path to '' as $$
  select case when p_table = 'order_lines' then 't.order_id in (select o.id from public.orders o where o.cafe_id = $1)' else 't.cafe_id = $1' end $$;

create or replace function private.restore_apply(p_cafe uuid, p_tables jsonb, p_trusted boolean)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_list text[] := private.restore_tables(); t text; v_rows jsonb; v_oid oid; v_pk text[]; v_cols text[]; v_exprs text[];
  v_n int; v_bad boolean; v_seq text; v_max bigint; v_counts jsonb := '{}'; v_items int; f record;
begin
  if jsonb_typeof(p_tables) is distinct from 'object' then raise exception 'ملف النسخة غير سليم.'; end if;
  foreach t in array v_list loop
    if jsonb_typeof(p_tables -> t) is distinct from 'array' then
      raise exception 'هذه النسخة قديمة ولا تشمل كل البيانات، فلا يمكن استرجاعها تلقائياً. تواصل مع فريق برايم كاش.';
    end if;
  end loop;
  select count(*) into v_items from public.menu_items i where i.cafe_id = p_cafe;

  -- المشغّلات تُوقف أثناء العملية حتى لا تُخصم المواد أو تُرسل الإشعارات مرة ثانية
  foreach t in array v_list loop execute format('alter table public.%I disable trigger user', t); end loop;

  -- 1) حذف ما ليس في النسخة (الفرع قبل الأصل)
  for i in reverse array_length(v_list, 1) .. 1 loop
    t := v_list[i];
    select array_agg(a.attname::text) into v_pk from pg_catalog.pg_index x
      join pg_catalog.pg_attribute a on a.attrelid = x.indrelid and a.attnum = any (x.indkey)
     where x.indrelid = format('public.%I', t)::regclass and x.indisprimary;
    execute format('delete from public.%1$I t where %2$s and not exists (select 1 from jsonb_populate_recordset(null::public.%1$I, $2) r where %3$s)',
      t, private.restore_scope(t),
      (select string_agg(case when c = 'cafe_id' then 'true' else format('r.%1$I = t.%1$I', c) end, ' and ') from unnest(v_pk) c))
      using p_cafe, p_tables -> t;
  end loop;

  -- 2) تحديث الموجود وإضافة الناقص (الأصل قبل الفرع)
  foreach t in array v_list loop
    v_rows := p_tables -> t; v_oid := format('public.%I', t)::regclass;
    v_counts := v_counts || jsonb_build_object(t, jsonb_array_length(v_rows));
    continue when jsonb_array_length(v_rows) = 0;
    select array_agg(a.attname::text) into v_pk from pg_catalog.pg_index x
      join pg_catalog.pg_attribute a on a.attrelid = x.indrelid and a.attnum = any (x.indkey)
     where x.indrelid = v_oid and x.indisprimary;
    -- الأعمدة الموجودة في الملف فقط؛ عمود أُضيف بعد النسخة يأخذ قيمته الافتراضية
    select array_agg(format('%I', a.attname) order by a.attnum),
           array_agg(case when a.attname = 'cafe_id' then '$1'
             when exists (select 1 from pg_catalog.pg_constraint k where k.conrelid = v_oid and k.contype = 'f' and k.confrelid = 'auth.users'::regclass and k.conkey = array[a.attnum])
               then format('(select u.id from auth.users u where u.id = r.%I)', a.attname)   -- حساب حُذف بعد النسخة
             else format('r.%I', a.attname) end order by a.attnum)
      into v_cols, v_exprs
      from pg_catalog.pg_attribute a
     where a.attrelid = v_oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
       and v_rows -> 0 ? a.attname::text and (p_trusted or a.attname <> 'token');
    -- رقم لم يصدره الخادم أصلاً = ملف معدّل باليد
    v_seq := case when 'id' = any (v_pk) then pg_get_serial_sequence(format('public.%I', t), 'id') end;
    if v_seq is not null then
      execute format('select max(r.id) from jsonb_populate_recordset(null::public.%I, $1) r', t) into v_max using v_rows;
      if v_max > coalesce(pg_catalog.pg_sequence_last_value(v_seq::regclass), 0) then raise exception 'ملف النسخة غير سليم.'; end if;
    end if;
    execute format('insert into public.%1$I as t (%2$s) overriding system value select %3$s from jsonb_populate_recordset(null::public.%1$I, $2) r on conflict (%4$s) do update set %5$s where %6$s',
      t, array_to_string(v_cols, ', '), array_to_string(v_exprs, ', '),
      (select string_agg(format('%I', c), ', ') from unnest(v_pk) c),
      (select string_agg(format('%1$s = excluded.%1$s', c), ', ') from unnest(v_cols) c where c <> 'token' and c <> all (array(select format('%I', k) from unnest(v_pk) k))),
      private.restore_scope(t)) using p_cafe, v_rows;
    get diagnostics v_n = row_count;
    if v_n <> jsonb_array_length(v_rows) then raise exception 'ملف النسخة لا يخص هذا النشاط.'; end if;
  end loop;

  -- 3) لا صف يشير إلى بيانات نشاط آخر
  for f in
    select c.relname::text child, p.relname::text parent,
           (select string_agg(format('p.%I = t.%I', pa.attname, ca.attname), ' and ')
              from unnest(k.conkey, k.confkey) u(ck, pk)
              join pg_catalog.pg_attribute ca on ca.attrelid = k.conrelid and ca.attnum = u.ck
              join pg_catalog.pg_attribute pa on pa.attrelid = k.confrelid and pa.attnum = u.pk) jn
      from pg_catalog.pg_constraint k join pg_catalog.pg_class c on c.oid = k.conrelid join pg_catalog.pg_class p on p.oid = k.confrelid
     where k.contype = 'f' and k.connamespace = 'public'::regnamespace and c.relname::text = any (v_list) and p.relname::text = any (v_list)
  loop
    execute format('select exists (select 1 from public.%I t join public.%I p on %s where %s and p.cafe_id <> $1)', f.child, f.parent, f.jn, private.restore_scope(f.child))
      into v_bad using p_cafe;
    if v_bad then raise exception 'ملف النسخة لا يخص هذا النشاط.'; end if;
  end loop;
  execute 'select exists (select 1 from jsonb_populate_recordset(null::public.order_lines, $2) r where not exists (select 1 from public.orders o where o.id = r.order_id and o.cafe_id = $1))'
    into v_bad using p_cafe, p_tables -> 'order_lines';
  if v_bad then raise exception 'ملف النسخة لا يخص هذا النشاط.'; end if;
  if (select count(*) from public.menu_items i where i.cafe_id = p_cafe) > greatest(v_items, coalesce(private.item_limit(p_cafe), 2147483647)) then
    raise exception 'عدد الأصناف في النسخة أكبر من حد باقتك.';
  end if;

  foreach t in array v_list loop execute format('alter table public.%I enable trigger user', t); end loop;
  return v_counts;
end;
$function$;

create or replace function private.restore_run(p_cafe uuid, p_tables jsonb, p_trusted boolean, p_label text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_now jsonb := '{}'; v_cnt jsonb := '{}'; v jsonb; t text; v_res jsonb; v_msg text;
begin
  perform 1 from public.cafes c where c.id = p_cafe for update;   -- لا طلب جديد لهذا النشاط أثناء العملية
  foreach t in array private.restore_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t where %s', t, private.restore_scope(t)) into v using p_cafe;
    v_now := v_now || jsonb_build_object(t, v);
    v_cnt := v_cnt || jsonb_build_object(t, jsonb_array_length(v));
  end loop;
  v_res := private.restore_apply(p_cafe, p_tables, p_trusted);
  insert into private.restore_points (cafe_id, by_name, counts, data) values (p_cafe, coalesce(private.my_name(p_cafe), ''), v_cnt, v_now);
  delete from private.restore_points p where p.cafe_id = p_cafe
     and p.id not in (select x.id from private.restore_points x where x.cafe_id = p_cafe order by x.id desc limit 3);
  perform private.audit(p_cafe, 'استرجاع نسخة', p_label, format('الطلبات %s ← %s، الأصناف %s ← %s',
    v_cnt ->> 'orders', v_res ->> 'orders', v_cnt ->> 'menu_items', v_res ->> 'menu_items'));
  perform private.menu_ping(p_cafe); perform private.orders_ping(p_cafe, null, null);
  return v_res;
exception
  when lock_not_available or deadlock_detected or query_canceled then raise exception 'النظام مشغول الآن، ولم يتغيّر شيء. حاول بعد دقيقة.';
  when integrity_constraint_violation or data_exception or cardinality_violation then
    get stacked diagnostics v_msg = message_text; raise log 'backup_restore %: %', p_cafe, v_msg;
    raise exception 'تعذّر استرجاع هذا الملف، ولم يتغيّر شيء من بياناتك. تواصل مع فريق برايم كاش.';
end;
$function$;

create or replace function public.backup_restore(p_cafe uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path to '' set statement_timeout to '60s' set lock_timeout to '4s' as $function$
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'استرجاع النسخة للمالك فقط'; end if;
  if p_data ->> 'format' is distinct from 'primeview-backup' then raise exception 'هذا ليس ملف نسخة احتياطية من برايم كاش.'; end if;
  if p_data #>> '{cafe,id}' is distinct from p_cafe::text then raise exception 'هذه النسخة لنشاط آخر.'; end if;
  return private.restore_run(p_cafe, p_data -> 'tables', false, 'من ملف بتاريخ ' || coalesce(to_char((p_data ->> 'created_at')::timestamptz at time zone 'Asia/Damascus', 'YYYY-MM-DD HH24:MI'), ''));
end;
$function$;

create or replace function public.backup_points(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'استرجاع النسخة للمالك فقط'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'at', p.at, 'by_name', p.by_name, 'counts', p.counts) order by p.id desc), '[]'::jsonb)
    from private.restore_points p where p.cafe_id = p_cafe);
end;
$function$;

create or replace function public.backup_undo(p_cafe uuid, p_point bigint)
returns jsonb language plpgsql security definer set search_path to '' set statement_timeout to '60s' set lock_timeout to '4s' as $function$
declare v jsonb; v_at timestamptz;
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'استرجاع النسخة للمالك فقط'; end if;
  select p.data, p.at into v, v_at from private.restore_points p where p.id = p_point and p.cafe_id = p_cafe;
  if v is null then raise exception 'هذه النسخة لم تعد موجودة.'; end if;
  return private.restore_run(p_cafe, v, true, 'تراجع إلى وضع ' || to_char(v_at at time zone 'Asia/Damascus', 'YYYY-MM-DD HH24:MI'));
end;
$function$;

revoke all on function private.restore_tables(), private.restore_scope(text), private.restore_apply(uuid, jsonb, boolean), private.restore_run(uuid, jsonb, boolean, text) from public, anon, authenticated;
revoke all on function public.backup_restore(uuid, jsonb), public.backup_points(uuid), public.backup_undo(uuid, bigint) from public, anon;
grant execute on function public.backup_restore(uuid, jsonb), public.backup_points(uuid), public.backup_undo(uuid, bigint) to authenticated;
