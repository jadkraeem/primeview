-- =========================================================
-- pv_0021: سعر الدولار، وقفل الطلب على شبكة المقهى، والنسخة الاحتياطية
-- - سعر الدولار للمالك فقط: سعر البيع يبقى بالليرة في menu_items، والدولار وسعر الصرف في جداول منفصلة.
--   عند تغيير سعر الصرف يُحسب سعر الأصناف المرتبطة بالدولار من جديد، بالتقريب لأقرب 5 للأعلى.
-- - قفل الواي فاي: إذا فُعّل لا يطلب الزبون ولا ينادي إلا من شبكة المقهى (عنوان IP من ترويسة Cloudflare
--   التي لا يستطيع المتصفح تزويرها). تصفّح المنيو يبقى متاحاً للجميع.
-- - النسخة الاحتياطية للمالك فقط: كل بيانات المقهى في ملف واحد، دون أسرار
--   (لا رموز PIN، ولا رموز الدعوة والتفعيل، ولا روابط تتبّع الطلبات وبطاقات الولاء).
-- =========================================================

-- ---------------------------------------------------------
-- سعر الدولار
-- ---------------------------------------------------------
create table if not exists public.fx_settings (
  cafe_id     uuid primary key references public.cafes (id) on delete cascade,
  usd_rate    numeric(14, 4) check (usd_rate > 0 and usd_rate <= 100000000),
  updated_at  timestamptz not null default now()
);
create table if not exists public.item_usd (
  item_id     bigint primary key references public.menu_items (id) on delete cascade,
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  usd         numeric(10, 2) check (usd is null or (usd > 0 and usd <= 100000)),
  updated_at  timestamptz not null default now()
);
create index if not exists item_usd_cafe_idx on public.item_usd (cafe_id);
alter table public.fx_settings enable row level security;
alter table public.item_usd enable row level security;
revoke all on public.fx_settings, public.item_usd from anon, authenticated;

-- السعر بالليرة من الدولار: لأقرب 5 للأعلى
create or replace function private.syp_from_usd(p_usd numeric, p_rate numeric) returns integer
language sql immutable set search_path = '' as $$
  select case when p_usd is null or p_rate is null then null
              else least((ceil(round(p_usd * p_rate / 5, 6)) * 5)::bigint, 1000000000)::integer end;
$$;

create or replace function private.fx_assert(p_cafe uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'سعر الدولار للمالك فقط'; end if;
  if not private.has_module(p_cafe, 'menu') then raise exception 'أداة المنيو غير مفعّلة أو الاشتراك منتهٍ (بياناتك محفوظة)'; end if;
end;
$$;

create or replace function public.fx_admin(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.fx_assert(p_cafe);
  return jsonb_build_object(
    'rate', (select f.usd_rate from public.fx_settings f where f.cafe_id = p_cafe),
    'updated_at', (select f.updated_at from public.fx_settings f where f.cafe_id = p_cafe),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'category', c.name, 'price', i.price, 'usd', u.usd)
                                         order by c.sort, c.id, i.sort, i.id)
                         from public.menu_items i join public.menu_categories c on c.id = i.category_id
                         left join public.item_usd u on u.item_id = i.id
                        where i.cafe_id = p_cafe), '[]'::jsonb));
end;
$$;

-- حفظ سعر الصرف وأسعار الأصناف بالدولار. p_items = [{id, usd|null}] (null = يُسعَّر بالليرة يدوياً)
create or replace function public.fx_save(p_cafe uuid, p_rate numeric, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_old numeric; v_r jsonb; v_id bigint; v_usd numeric; v_n integer := 0; v_linked integer;
begin
  perform private.fx_assert(p_cafe);
  if p_rate is not null and (p_rate <= 0 or p_rate > 100000000) then raise exception 'سعر الصرف غير صالح'; end if;
  if p_items is not null and (jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 2000) then
    raise exception 'بيانات الأصناف غير صالحة';
  end if;
  select f.usd_rate into v_old from public.fx_settings f where f.cafe_id = p_cafe;
  insert into public.fx_settings (cafe_id, usd_rate, updated_at) values (p_cafe, p_rate, now())
  on conflict (cafe_id) do update set usd_rate = excluded.usd_rate,
    updated_at = case when public.fx_settings.usd_rate is distinct from excluded.usd_rate then now() else public.fx_settings.updated_at end;

  for v_r in select e from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e loop
    if jsonb_typeof(v_r -> 'id') <> 'number' then raise exception 'صنف غير صالح'; end if;
    v_id := (v_r ->> 'id')::bigint;
    if not exists (select 1 from public.menu_items i where i.id = v_id and i.cafe_id = p_cafe) then raise exception 'صنف غير موجود'; end if;
    if v_r -> 'usd' is null or jsonb_typeof(v_r -> 'usd') = 'null' then v_usd := null;
    elsif jsonb_typeof(v_r -> 'usd') = 'number' then v_usd := round((v_r ->> 'usd')::numeric, 2);
    else raise exception 'سعر الدولار غير صالح'; end if;
    if v_usd is not null and (v_usd <= 0 or v_usd > 100000) then raise exception 'سعر الدولار غير صالح'; end if;
    insert into public.item_usd (item_id, cafe_id, usd, updated_at) values (v_id, p_cafe, v_usd, now())
    on conflict (item_id) do update set usd = excluded.usd, updated_at = now()
      where public.item_usd.usd is distinct from excluded.usd;
  end loop;

  -- إعادة الحساب: كل صنف مرتبط بالدولار يأخذ سعره بالليرة من سعر الصرف الحالي
  if p_rate is not null then
    update public.menu_items i set price = private.syp_from_usd(u.usd, p_rate), updated_at = now()
      from public.item_usd u
     where u.item_id = i.id and u.cafe_id = p_cafe and u.usd is not null
       and i.price is distinct from private.syp_from_usd(u.usd, p_rate);
    get diagnostics v_n = row_count;
  end if;
  select count(*) into v_linked from public.item_usd u where u.cafe_id = p_cafe and u.usd is not null;

  if v_old is distinct from p_rate or v_n > 0 then
    perform private.audit(p_cafe, 'سعر الدولار', 'سعر الصرف',
      'من ' || coalesce(v_old::numeric(14, 2)::text, '—') || ' إلى ' || coalesce(p_rate::numeric(14, 2)::text, '—')
      || ' ل.س · تغيّر سعر ' || v_n || ' صنف · المرتبطة بالدولار ' || v_linked);
  end if;
  if v_n > 0 then perform private.menu_ping(p_cafe); end if;
  return jsonb_build_object('changed', v_n, 'linked', v_linked);
end;
$$;

-- ---------------------------------------------------------
-- قفل الطلب على شبكة المقهى
-- ---------------------------------------------------------
create table if not exists public.wifi_settings (
  cafe_id     uuid primary key references public.cafes (id) on delete cascade,
  locked      boolean not null default false,
  networks    cidr[] not null default '{}' check (cardinality(networks) <= 10),
  message     text check (message is null or char_length(message) between 1 and 200),
  updated_at  timestamptz not null default now()
);
alter table public.wifi_settings enable row level security;
revoke all on public.wifi_settings from anon, authenticated;

-- عنوان الجهاز من ترويسة Cloudflare (لا يزوّرها المتصفح)
create or replace function private.client_ip() returns inet
language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  v := nullif(btrim(current_setting('request.headers', true)::json ->> 'cf-connecting-ip'), '');
  if v is null then return null; end if;
  return v::inet;
exception when others then return null;
end;
$$;

create or replace function private.wifi_ok(p_cafe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (not w.locked) or exists (select 1 from unnest(w.networks) n where private.client_ip() <<= n)
                     from public.wifi_settings w where w.cafe_id = p_cafe), true);
$$;

create or replace function private.wifi_msg(p_cafe uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select w.message from public.wifi_settings w where w.cafe_id = p_cafe),
                  'الطلب متاح فقط من شبكة الواي فاي في المقهى. اتصل بالشبكة ثم أعد المحاولة.');
$$;

-- للمنيو: هل القفل مفعّل، وهل هذا الجهاز على شبكة المقهى
create or replace function private.wifi_info(p_cafe uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('locked', coalesce((select w.locked from public.wifi_settings w where w.cafe_id = p_cafe), false),
                            'ok', private.wifi_ok(p_cafe), 'message', private.wifi_msg(p_cafe));
$$;

create or replace function private.wifi_assert(p_cafe uuid, p_edit boolean) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe);
begin
  if v_role is null or v_role = 'kitchen' then raise exception 'ليست لديك صلاحية على هذا المقهى'; end if;
  if p_edit and v_role not in ('owner', 'manager') then raise exception 'إعداد الشبكة للمالك أو المدير فقط'; end if;
  if not private.has_module(p_cafe, 'orders') then raise exception 'أداة الطلبات غير مفعّلة أو الاشتراك منتهٍ (بياناتك محفوظة)'; end if;
end;
$$;

create or replace function public.wifi_admin(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v inet := private.client_ip();
begin
  perform private.wifi_assert(p_cafe, false);
  return jsonb_build_object(
    'locked', coalesce((select w.locked from public.wifi_settings w where w.cafe_id = p_cafe), false),
    'networks', coalesce((select to_jsonb(w.networks::text[]) from public.wifi_settings w where w.cafe_id = p_cafe), '[]'::jsonb),
    'message', (select w.message from public.wifi_settings w where w.cafe_id = p_cafe),
    'ip', host(v),
    'suggested', case when v is null then null when family(v) = 4 then host(v) || '/32' else network(set_masklen(v, 64))::text end,
    'ok_now', private.wifi_ok(p_cafe),
    'can_edit', private.member_role(p_cafe) in ('owner', 'manager'));
end;
$$;

create or replace function public.wifi_save(p_cafe uuid, p_locked boolean, p_networks text[], p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nets cidr[] := '{}'; v_txt text; v_msg text := nullif(btrim(coalesce(p_message, '')), '');
        v_old public.wifi_settings;
begin
  perform private.wifi_assert(p_cafe, true);
  if coalesce(cardinality(p_networks), 0) > 10 then raise exception 'الحد الأقصى 10 عناوين'; end if;
  if char_length(v_msg) > 200 then raise exception 'الرسالة طويلة: 200 حرف على الأكثر'; end if;
  foreach v_txt in array coalesce(p_networks, '{}') loop
    v_txt := btrim(v_txt);
    continue when v_txt = '';
    begin v_nets := v_nets || network(v_txt::inet)::cidr;
    exception when others then raise exception 'العنوان «%» غير صالح. مثال صحيح: 185.12.34.56', left(v_txt, 50); end;
  end loop;
  select array_agg(distinct n order by n) into v_nets from unnest(v_nets) n;
  v_nets := coalesce(v_nets, '{}');
  if coalesce(p_locked, false) and cardinality(v_nets) = 0 then raise exception 'أضف عنوان شبكة واحداً على الأقل قبل تفعيل القفل'; end if;
  select * into v_old from public.wifi_settings w where w.cafe_id = p_cafe;
  insert into public.wifi_settings (cafe_id, locked, networks, message, updated_at)
  values (p_cafe, coalesce(p_locked, false), v_nets, v_msg, now())
  on conflict (cafe_id) do update set locked = excluded.locked, networks = excluded.networks, message = excluded.message, updated_at = now();
  if v_old.locked is distinct from coalesce(p_locked, false) or v_old.networks is distinct from v_nets or v_old.message is distinct from v_msg then
    perform private.audit(p_cafe, 'شبكة الواي فاي', case when coalesce(p_locked, false) then 'القفل مفعّل' else 'القفل متوقف' end,
      'العناوين: ' || coalesce(nullif(array_to_string(v_nets::text[], '، '), ''), 'لا يوجد'));
    perform private.menu_ping(p_cafe);
  end if;
  return public.wifi_admin(p_cafe);
end;
$$;

-- ---------------------------------------------------------
-- النسخة الاحتياطية (المالك فقط، حتى بعد انتهاء الاشتراك)
-- ---------------------------------------------------------
create or replace function public.backup_export(p_cafe uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_tables jsonb := '{}'::jsonb; v_name text; v jsonb;
  -- جداول المقهى بعمود cafe_id. لا تُصدَّر: pin_accounts، pin_attempts، staff_invites، activation_codes، ai_usage
  v_list text[] := array['cafe_members', 'subscriptions', 'menu_categories', 'menu_items', 'item_usd', 'fx_settings',
    'offers', 'cafe_events', 'menu_style', 'order_settings', 'call_settings', 'cafe_tables', 'wifi_settings',
    'orders', 'shifts', 'expenses', 'employees', 'salary_payments', 'hall_staff',
    'inv_materials', 'inv_recipes', 'inv_moves', 'loyalty_settings', 'loyalty_cards', 'loyalty_moves',
    'table_calls', 'approval_requests', 'print_log', 'audit_log'];
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'النسخة الاحتياطية للمالك فقط'; end if;
  foreach v_name in array v_list loop
    if to_regclass('public.' || v_name) is null then continue; end if;
    -- الرموز السرية (روابط التتبّع والبطاقات) تُحذف من النسخة
    execute format('select coalesce(jsonb_agg(to_jsonb(t) - ''token'' - ''pin_hash'' - ''code_hash''), ''[]''::jsonb) from public.%I t where t.cafe_id = $1', v_name)
      into v using p_cafe;
    v_tables := v_tables || jsonb_build_object(v_name, v);
  end loop;
  v_tables := v_tables || jsonb_build_object('order_lines',
    (select coalesce(jsonb_agg(to_jsonb(l) order by l.id), '[]'::jsonb) from public.order_lines l
       join public.orders o on o.id = l.order_id where o.cafe_id = p_cafe));
  perform private.audit(p_cafe, 'نسخة احتياطية', 'تنزيل نسخة', '');
  return jsonb_build_object('format', 'primeview-backup', 'version', 1, 'created_at', now(),
    'cafe', (select to_jsonb(c) from public.cafes c where c.id = p_cafe),
    'tables', v_tables);
end;
$$;

-- ---------------------------------------------------------
-- نعدّل النص الحيّ للدوال بدل إعادة كتابتها، ونتأكد أن كل تبديل حدث.
-- ---------------------------------------------------------
do $mig$
declare v_def text; v_new text;
  v_patches text[][] := array[
    ['public.public_place_order(text,text,integer,text,text,jsonb)',
     'v_o := private.create_order(v_cafe,',
     'if not private.wifi_ok(v_cafe) then raise exception ''%'', private.wifi_msg(v_cafe); end if;
  v_o := private.create_order(v_cafe,',
     'wifi_ok'],
    ['public.public_call(text,integer,text)',
     'insert into public.table_calls (cafe_id, table_no, kind)',
     'if not private.wifi_ok(v_cafe) then raise exception ''%'', private.wifi_msg(v_cafe); end if;
  insert into public.table_calls (cafe_id, table_no, kind)',
     'wifi_ok'],
    ['public.public_menu(text)',
     '''tape'', private.tape_texts(v_cafe.id),',
     '''wifi'', case when v_orders then private.wifi_info(v_cafe.id) end,
    ''tape'', private.tape_texts(v_cafe.id),',
     'wifi_info']
  ];
  i integer;
begin
  for i in 1 .. array_length(v_patches, 1) loop
    v_def := pg_get_functiondef(v_patches[i][1]::regprocedure);
    if position(v_patches[i][4] in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, v_patches[i][2], ''))) / length(v_patches[i][2]) <> 1 then
      raise exception 'pv_0021: % لم يتطابق النص المتوقع', v_patches[i][1];
    end if;
    v_new := replace(v_def, v_patches[i][2], v_patches[i][3]);
    execute v_new;
  end loop;
end;
$mig$;

revoke all on function private.syp_from_usd(numeric, numeric), private.fx_assert(uuid), private.client_ip(), private.wifi_ok(uuid),
  private.wifi_msg(uuid), private.wifi_info(uuid), private.wifi_assert(uuid, boolean) from public, anon, authenticated;
revoke all on function public.fx_admin(uuid), public.fx_save(uuid, numeric, jsonb), public.wifi_admin(uuid),
  public.wifi_save(uuid, boolean, text[], text), public.backup_export(uuid) from public, anon;
grant execute on function public.fx_admin(uuid), public.fx_save(uuid, numeric, jsonb), public.wifi_admin(uuid),
  public.wifi_save(uuid, boolean, text[], text), public.backup_export(uuid) to authenticated;
