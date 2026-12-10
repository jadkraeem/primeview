-- =========================================================
-- pv_0023: الفروع (فرع إضافي بنظام موحّد)
-- - الفرع مقهى كامل (منيو وطلبات وموظفون وصندوق ورابط QR خاص به) مرتبط بالمقهى الرئيسي عبر parent_id.
-- - يفتحه المالك بنفسه من شاشة «الفروع» ضمن العدد المشترى في الوحدة 'branch' (مثلاً {"branch": 2}).
-- - اشتراك الفرع نسخة من اشتراك الرئيسي، ويتبعه تلقائياً عند التجديد أو تغيير الوحدات.
-- - المالك يرى ملخّص اليوم لكل الفروع معاً، وينسخ المنيو من فرع إلى فرع فارغ.
-- لا حذف للبيانات في هذا الملف.
-- =========================================================

alter table public.cafes add column if not exists parent_id uuid references public.cafes (id) on delete cascade;
alter table public.cafes add column if not exists branch_label text;
do $$ begin
  alter table public.cafes add constraint cafes_branch_label_len check (branch_label is null or char_length(branch_label) between 2 and 40);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.cafes add constraint cafes_parent_not_self check (parent_id is distinct from id);
exception when duplicate_object then null; end $$;
create index if not exists cafes_parent_idx on public.cafes (parent_id);

-- المقهى الرئيسي لأي مقهى (نفسه إن لم يكن فرعاً)
create or replace function private.main_cafe(p_cafe uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(parent_id, id) from public.cafes where id = p_cafe;
$$;

-- عدد الفروع المسموح من الوحدة: رقم، أو 1 إذا كانت القيمة غير رقمية
create or replace function private.branch_quota(p_modules jsonb) returns integer
language sql immutable set search_path = '' as $$
  select case when p_modules is null or not (p_modules ? 'branch') then 0
              when jsonb_typeof(p_modules -> 'branch') = 'number' then greatest(least((p_modules ->> 'branch')::numeric, 20)::integer, 0)
              else 1 end;
$$;

-- المالك وحده، على المقهى الرئيسي، ومع وحدة الفروع
create or replace function private.branch_assert(p_main uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.member_role(p_main) is distinct from 'owner' then raise exception 'إدارة الفروع للمالك فقط'; end if;
  if (select parent_id from public.cafes where id = p_main) is not null then raise exception 'افتح الفروع من المقهى الرئيسي'; end if;
  if not private.has_module(p_main, 'branch') then raise exception 'خدمة الفروع غير مفعّلة في باقتك'; end if;
end;
$$;

-- ---------------------------------------------------------
-- اشتراك الفرع يتبع الرئيسي دائماً
-- ---------------------------------------------------------
create or replace function private.branch_sub_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select parent_id from public.cafes where id = new.cafe_id) is null then
    update public.subscriptions s
       set modules = new.modules, starts_at = new.starts_at, ends_at = new.ends_at, order_id = new.order_id, updated_at = now()
      from public.cafes c
     where c.parent_id = new.cafe_id and s.cafe_id = c.id
       and (s.modules, s.starts_at, s.ends_at, s.order_id) is distinct from (new.modules, new.starts_at, new.ends_at, new.order_id);
  end if;
  return null;
end;
$$;
create or replace trigger subscriptions_branch_sync after insert or update on public.subscriptions
  for each row execute function private.branch_sub_sync();

-- ---------------------------------------------------------
-- قائمة الفروع وفتح فرع جديد وتسميته
-- ---------------------------------------------------------
create or replace function public.branches_list(p_main uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_sub public.subscriptions;
begin
  perform private.branch_assert(p_main);
  select * into v_sub from public.subscriptions where cafe_id = p_main;
  return jsonb_build_object(
    'quota', private.branch_quota(v_sub.modules),
    'main', (select jsonb_build_object('id', id, 'slug', slug, 'name', name) from public.cafes where id = p_main),
    'branches', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'label', c.branch_label,
        'created_at', c.created_at,
        'categories', (select count(*) from public.menu_categories where cafe_id = c.id),
        'items', (select count(*) from public.menu_items where cafe_id = c.id),
        'staff', (select count(*) from public.cafe_members where cafe_id = c.id and role <> 'owner'))
        order by c.created_at) from public.cafes c where c.parent_id = p_main), '[]'::jsonb));
end;
$$;

create or replace function public.branch_create(p_main uuid, p_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_main public.cafes; v_sub public.subscriptions; v_id uuid; v_slug text;
begin
  perform private.branch_assert(p_main);
  p_label := btrim(coalesce(p_label, ''));
  if char_length(p_label) not between 2 and 40 then raise exception 'اسم الفرع من 2 إلى 40 حرفاً'; end if;
  select * into v_main from public.cafes where id = p_main for update;
  select * into v_sub from public.subscriptions where cafe_id = p_main;
  if (select count(*) from public.cafes where parent_id = p_main) >= private.branch_quota(v_sub.modules) then
    raise exception 'وصلت إلى عدد الفروع في باقتك. تواصل معنا لإضافة فرع آخر';
  end if;
  if exists (select 1 from public.cafes where parent_id = p_main and lower(branch_label) = lower(p_label)) then
    raise exception 'يوجد فرع بهذا الاسم';
  end if;
  loop
    v_slug := 'cafe-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    exit when not exists (select 1 from public.cafes where slug = v_slug);
  end loop;
  insert into public.cafes (slug, name, logo_url, brand_color, receipt, parent_id, branch_label)
  values (v_slug, left(v_main.name || ' — ' || p_label, 80), v_main.logo_url, v_main.brand_color, v_main.receipt, p_main, p_label)
  returning id into v_id;
  insert into public.cafe_members (cafe_id, user_id, role, name)
  select v_id, m.user_id, 'owner', m.name from public.cafe_members m where m.cafe_id = p_main and m.role = 'owner';
  insert into public.subscriptions (cafe_id, modules, starts_at, ends_at, order_id)
  values (v_id, v_sub.modules, v_sub.starts_at, v_sub.ends_at, v_sub.order_id);
  perform private.audit(p_main, 'فتح فرع', p_label, v_slug);
  return jsonb_build_object('id', v_id, 'slug', v_slug);
end;
$$;

create or replace function public.branch_rename(p_branch uuid, p_label text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_main uuid := (select parent_id from public.cafes where id = p_branch); v_old text;
begin
  if v_main is null then raise exception 'الفرع غير موجود'; end if;
  perform private.branch_assert(v_main);
  p_label := btrim(coalesce(p_label, ''));
  if char_length(p_label) not between 2 and 40 then raise exception 'اسم الفرع من 2 إلى 40 حرفاً'; end if;
  if exists (select 1 from public.cafes where parent_id = v_main and id <> p_branch and lower(branch_label) = lower(p_label)) then
    raise exception 'يوجد فرع بهذا الاسم';
  end if;
  select branch_label into v_old from public.cafes where id = p_branch;
  update public.cafes set branch_label = p_label,
         name = left((select name from public.cafes where id = v_main) || ' — ' || p_label, 80)
   where id = p_branch;
  perform private.audit(v_main, 'تسمية فرع', p_label, coalesce(v_old, ''));
end;
$$;

-- ---------------------------------------------------------
-- نسخ المنيو من مقهى إلى فرع فارغ من العائلة نفسها
-- الصور: يُعاد المسار إلى مجلد الفرع، ويرجع للمتصفح قائمة (من، إلى) لينسخ الملفات نفسها.
-- ---------------------------------------------------------
create or replace function public.branch_copy_menu(p_from uuid, p_to uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_main uuid := private.main_cafe(p_from); k record; r record; v_cat bigint; v_item bigint; v_cats int := 0; v_items int := 0;
        v_imgs jsonb := '[]'::jsonb; v_dst text;
begin
  if v_main is null or p_from = p_to or private.main_cafe(p_to) is distinct from v_main then raise exception 'اختر فرعين من مقهاك'; end if;
  perform private.branch_assert(v_main);
  if private.member_role(p_from) is distinct from 'owner' or private.member_role(p_to) is distinct from 'owner' then
    raise exception 'إدارة الفروع للمالك فقط';
  end if;
  if exists (select 1 from public.menu_items where cafe_id = p_to) or exists (select 1 from public.menu_categories where cafe_id = p_to) then
    raise exception 'منيو الفرع ليس فارغاً. النسخ لفرع منيوه فارغ فقط';
  end if;
  for k in select * from public.menu_categories where cafe_id = p_from order by sort, id loop
    insert into public.menu_categories (cafe_id, name, sort) values (p_to, k.name, k.sort) returning id into v_cat;
    v_cats := v_cats + 1;
    for r in select i.*, u.usd from public.menu_items i left join public.item_usd u on u.item_id = i.id
              where i.cafe_id = p_from and i.category_id = k.id
              order by i.sort, i.id loop
      v_dst := case when r.image_path <> '' then p_to::text || '/' || regexp_replace(r.image_path, '^.*/', '') else '' end;
      insert into public.menu_items (cafe_id, category_id, name, description, price, image_path, available, sort, hidden, off_label)
      values (p_to, v_cat, r.name, r.description, r.price, v_dst, r.available, r.sort, r.hidden, r.off_label)
      returning id into v_item;
      if r.usd is not null then insert into public.item_usd (item_id, cafe_id, usd) values (v_item, p_to, r.usd); end if;
      if v_dst <> '' then v_imgs := v_imgs || jsonb_build_object('src', r.image_path, 'dst', v_dst); end if;
      v_items := v_items + 1;
    end loop;
  end loop;
  insert into public.menu_style (cafe_id, tape_speed, tape_color, tape_bright, tape_glow)
  select p_to, tape_speed, tape_color, tape_bright, tape_glow from public.menu_style where cafe_id = p_from
  on conflict (cafe_id) do nothing;
  insert into public.fx_settings (cafe_id, usd_rate) select p_to, usd_rate from public.fx_settings where cafe_id = p_from
  on conflict (cafe_id) do nothing;
  perform private.audit(p_to, 'نسخ المنيو', (select coalesce(branch_label, name) from public.cafes where id = p_from),
                        v_cats || ' قسم، ' || v_items || ' صنف');
  perform private.menu_ping(p_to);
  return jsonb_build_object('categories', v_cats, 'items', v_items, 'images', v_imgs);
end;
$$;

-- صورة لم يُنسخ ملفها: يُزال مسارها كي لا تظهر صورة مكسورة
create or replace function public.branch_clear_images(p_cafe uuid, p_paths text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'إدارة الفروع للمالك فقط'; end if;
  update public.menu_items set image_path = '', updated_at = now()
   where cafe_id = p_cafe and image_path <> '' and image_path = any (coalesce(p_paths, '{}'));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------------------------------------------------------
-- ملخّص اليوم لكل الفروع (للمالك): المبيعات والطلبات والوردية والموافقات والمخزون
-- ---------------------------------------------------------
create or replace function public.branches_overview(p_main uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'Asia/Damascus')::date;
begin
  perform private.branch_assert(p_main);
  return (
    with fam as (select c.id, c.slug, c.name, c.branch_label, c.parent_id is null is_main, c.created_at
                   from public.cafes c where c.id = p_main or c.parent_id = p_main),
         rows as (
           select f.*, (
             with o as (select * from public.orders where cafe_id = f.id and day = v_day)
             select jsonb_build_object(
               'sales',  (select coalesce(sum(total), 0) from o where paid_at is not null and status <> 'cancelled'),
               'orders', (select count(*) from o where status <> 'cancelled'),
               'live',   (select count(*) from o where status in ('new', 'preparing', 'ready')),
               'unpaid', (select coalesce(sum(total), 0) from o where paid_at is null and status <> 'cancelled'))) t,
             (select jsonb_build_object('by', s.opened_by_name, 'at', s.opened_at) from public.shifts s
               where s.cafe_id = f.id and s.closed_at is null order by s.opened_at desc limit 1) shift,
             (select count(*) from public.approval_requests where cafe_id = f.id and status = 'pending') approvals,
             (select count(*) from public.inv_materials where cafe_id = f.id and active and min_stock > 0 and stock <= min_stock) low_stock,
             (select coalesce(sum(amount), 0) from public.expenses where cafe_id = f.id and day = v_day) expenses
           from fam f)
    select jsonb_build_object('day', v_day,
      'cafes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'slug', slug, 'name', name, 'label', branch_label, 'main', is_main,
          'sales', (t ->> 'sales')::bigint, 'orders', (t ->> 'orders')::int, 'live', (t ->> 'live')::int,
          'unpaid', (t ->> 'unpaid')::bigint, 'expenses', expenses, 'shift', shift, 'approvals', approvals, 'low_stock', low_stock)
          order by not is_main, created_at) from rows), '[]'::jsonb),
      'total_sales',  (select coalesce(sum((t ->> 'sales')::bigint), 0) from rows),
      'total_orders', (select coalesce(sum((t ->> 'orders')::int), 0) from rows),
      'total_expenses', (select coalesce(sum(expenses), 0) from rows))
  );
end;
$$;

-- ---------------------------------------------------------
-- my_cafes: إضافة الرئيسي واسم الفرع
-- ---------------------------------------------------------
do $$
declare v_def text := pg_get_functiondef('public.my_cafes()'::regprocedure); v_new text;
begin
  if position('''parent_id''' in v_def) > 0 then return; end if;
  v_new := replace(v_def, '''brand_color'', c.brand_color,', '''brand_color'', c.brand_color, ''parent_id'', c.parent_id, ''branch_label'', c.branch_label,');
  if v_new = v_def then raise exception 'my_cafes: لم يُعثر على موضع التعديل'; end if;
  execute v_new;
end $$;

revoke all on function private.main_cafe(uuid), private.branch_quota(jsonb), private.branch_assert(uuid), private.branch_sub_sync()
  from public, anon, authenticated;
revoke all on function public.branches_list(uuid), public.branch_create(uuid, text), public.branch_rename(uuid, text),
  public.branch_copy_menu(uuid, uuid), public.branch_clear_images(uuid, text[]), public.branches_overview(uuid) from public, anon;
grant execute on function public.branches_list(uuid), public.branch_create(uuid, text), public.branch_rename(uuid, text),
  public.branch_copy_menu(uuid, uuid), public.branch_clear_images(uuid, text[]), public.branches_overview(uuid) to authenticated;
