-- =========================================================
-- PrimeView — 0005: أداة المنيو (المرحلة ٢)
-- أقسام وأصناف لكل مقهى + صور بمخزن cafe-media (مجلد لكل مقهى) + لوغو المقهى.
-- التعديل: المالك أو المدير، والوحدة 'menu' مفعّلة (أو ضمن فترة السماح).
-- «نفد / متوفر»: أي عضو بالمقهى (الكاشير مثلاً).
-- الزبون يقرأ المنيو بدالة public_menu فقط، وما بتشتغل إذا الاشتراك مقفول.
-- التحديث الحي: كل تعديل يبعت إشارة على قناة عامة 'menu:<cafe_id>' (بدون بيانات).
-- غير مدمّر: جداول ودوال جديدة، و update_my_cafe تُستبدل بنفس التوقيع.
-- =========================================================

create table if not exists public.menu_categories (
  id          bigint generated always as identity primary key,
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (id, cafe_id)
);
create index if not exists menu_categories_cafe_idx on public.menu_categories (cafe_id, sort);

create table if not exists public.menu_items (
  id           bigint generated always as identity primary key,
  cafe_id      uuid not null references public.cafes (id) on delete cascade,
  category_id  bigint not null,
  name         text not null check (char_length(name) between 1 and 80),
  description  text not null default '' check (char_length(description) <= 300),
  price        integer not null check (price between 0 and 1000000000),
  image_path   text not null default '',
  available    boolean not null default true,
  sort         integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- الصنف لازم يكون بقسم من نفس المقهى
  foreign key (category_id, cafe_id) references public.menu_categories (id, cafe_id) on delete cascade,
  -- الصورة بمجلد نفس المقهى فقط
  check (image_path = '' or image_path ~ ('^' || cafe_id::text || '/[a-z0-9-]{8,64}\.(webp|jpg|jpeg|png)$'))
);
create index if not exists menu_items_cafe_idx on public.menu_items (cafe_id, category_id, sort);

alter table public.menu_categories enable row level security;
alter table public.menu_items      enable row level security;
revoke all on public.menu_categories, public.menu_items from anon, authenticated;

-- ---------------------------------------------------------
-- مساعدات
-- ---------------------------------------------------------
create or replace function private.menu_can_view(p_cafe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_module(p_cafe, 'menu');
$$;

create or replace function private.menu_can_edit(p_cafe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_module(p_cafe, 'menu') and coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false);
$$;

-- رسالة واضحة: مين ممنوع، ولّا الاشتراك منتهي
create or replace function private.menu_assert_edit(p_cafe uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false) then
    raise exception 'تعديل المنيو للمالك أو المدير فقط';
  end if;
  if not private.has_module(p_cafe, 'menu') then
    raise exception 'اشتراك المنيو منتهي. جدّد اشتراكك لترجع تعدّل (بياناتك محفوظة)';
  end if;
end;
$$;

-- رفع الصور: المجلد الأول من اسم الملف = رقم المقهى، ومحدود بعدد ملفات
create or replace function private.cafe_media_ok(p_folder text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select private.menu_can_edit(c.id) from public.cafes c where c.id::text = p_folder), false);
$$;
create or replace function private.cafe_media_can_add(p_folder text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.cafe_media_ok(p_folder)
     and (select count(*) from storage.objects o where o.bucket_id = 'cafe-media' and o.name like p_folder || '/%') < 600;
$$;

-- إشارة «تغيّر المنيو» للزبائن الفاتحين الصفحة (أي فشل هون ما بيوقف الحفظ)
create or replace function private.menu_ping(p_cafe uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'changed', 'menu:' || p_cafe::text, false);
exception when others then null;
end;
$$;

revoke all on function private.menu_can_view(uuid), private.menu_can_edit(uuid), private.cafe_media_ok(text),
  private.cafe_media_can_add(text), private.menu_ping(uuid), private.menu_assert_edit(uuid) from public;
grant execute on function private.cafe_media_ok(text), private.cafe_media_can_add(text) to authenticated;

-- ---------------------------------------------------------
-- مخزن الصور: عام للقراءة (رابط مباشر)، والكتابة بسياسات
-- ---------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cafe-media', 'cafe-media', true, 1572864, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists cafe_media_select on storage.objects;
drop policy if exists cafe_media_insert on storage.objects;
drop policy if exists cafe_media_update on storage.objects;
drop policy if exists cafe_media_delete on storage.objects;
create policy cafe_media_select on storage.objects for select to authenticated
  using (bucket_id = 'cafe-media' and (select private.cafe_media_ok((storage.foldername(name))[1])));
create policy cafe_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'cafe-media' and (select private.cafe_media_can_add((storage.foldername(name))[1])));
create policy cafe_media_update on storage.objects for update to authenticated
  using (bucket_id = 'cafe-media' and (select private.cafe_media_ok((storage.foldername(name))[1])))
  with check (bucket_id = 'cafe-media' and (select private.cafe_media_ok((storage.foldername(name))[1])));
create policy cafe_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'cafe-media' and (select private.cafe_media_ok((storage.foldername(name))[1])));

-- ---------------------------------------------------------
-- للمقهى (التطبيق)
-- ---------------------------------------------------------
-- المنيو كامل للتعديل
create or replace function public.menu_admin(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.menu_can_view(p_cafe) then raise exception 'أداة المنيو غير مفعّلة لهذا المقهى'; end if;
  return jsonb_build_object(
    'can_edit', private.menu_can_edit(p_cafe),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort, id)
                            from public.menu_categories where cafe_id = p_cafe), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'category_id', category_id, 'name', name,
                              'description', description, 'price', price, 'image_path', image_path, 'available', available)
                              order by sort, id)
                       from public.menu_items where cafe_id = p_cafe), '[]'::jsonb));
end;
$$;

-- إضافة أو تعديل قسم (p_id فاضي = جديد)
create or replace function public.menu_save_category(p_cafe uuid, p_id bigint, p_name text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform private.menu_assert_edit(p_cafe);
  p_name := btrim(coalesce(p_name, ''));
  if char_length(p_name) not between 1 and 60 then raise exception 'اسم القسم غير صالح'; end if;
  if p_id is null then
    if (select count(*) from public.menu_categories where cafe_id = p_cafe) >= 40 then raise exception 'وصلت للحد الأعلى (40 قسم)'; end if;
    insert into public.menu_categories (cafe_id, name, sort)
    values (p_cafe, p_name, coalesce((select max(sort) + 1 from public.menu_categories where cafe_id = p_cafe), 0))
    returning id into v_id;
  else
    update public.menu_categories set name = p_name where id = p_id and cafe_id = p_cafe returning id into v_id;
    if v_id is null then raise exception 'القسم غير موجود'; end if;
  end if;
  perform private.menu_ping(p_cafe);
  return v_id;
end;
$$;

-- حذف قسم مع أصنافه: يرجّع مسارات صورهم ليحذفها التطبيق من المخزن
create or replace function public.menu_delete_category(p_cafe uuid, p_id bigint) returns text[]
language plpgsql security definer set search_path = '' as $$
declare v_paths text[];
begin
  perform private.menu_assert_edit(p_cafe);
  select coalesce(array_agg(image_path) filter (where image_path <> ''), '{}') into v_paths
    from public.menu_items where cafe_id = p_cafe and category_id = p_id;
  delete from public.menu_categories where id = p_id and cafe_id = p_cafe;
  if not found then raise exception 'القسم غير موجود'; end if;
  perform private.menu_ping(p_cafe);
  return v_paths;
end;
$$;

-- إضافة أو تعديل صنف: {id?, category_id, name, description, price, image_path, available}
create or replace function public.menu_save_item(p_cafe uuid, p_item jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_cat bigint; v_name text; v_desc text; v_price numeric; v_img text; v_av boolean;
begin
  perform private.menu_assert_edit(p_cafe);
  if jsonb_typeof(p_item) is distinct from 'object' then raise exception 'بيانات الصنف غير صالحة'; end if;
  v_cat   := (p_item ->> 'category_id')::bigint;
  v_name  := btrim(coalesce(p_item ->> 'name', ''));
  v_desc  := btrim(coalesce(p_item ->> 'description', ''));
  v_img   := coalesce(p_item ->> 'image_path', '');
  v_av    := coalesce((p_item ->> 'available')::boolean, true);
  if jsonb_typeof(p_item -> 'price') <> 'number' then raise exception 'السعر غير صالح'; end if;
  v_price := (p_item ->> 'price')::numeric;
  if v_price <> trunc(v_price) or v_price < 0 or v_price > 1000000000 then raise exception 'السعر غير صالح'; end if;
  if char_length(v_name) not between 1 and 80 then raise exception 'اسم الصنف غير صالح'; end if;
  if char_length(v_desc) > 300 then raise exception 'الوصف طويل (300 حرف كحد أعلى)'; end if;
  if not exists (select 1 from public.menu_categories where id = v_cat and cafe_id = p_cafe) then raise exception 'القسم غير موجود'; end if;
  if v_img <> '' and v_img !~ ('^' || p_cafe::text || '/[a-z0-9-]{8,64}\.(webp|jpg|jpeg|png)$') then raise exception 'الصورة غير صالحة'; end if;

  if p_item ->> 'id' is null then
    if (select count(*) from public.menu_items where cafe_id = p_cafe) >= 400 then raise exception 'وصلت للحد الأعلى (400 صنف)'; end if;
    insert into public.menu_items (cafe_id, category_id, name, description, price, image_path, available, sort)
    values (p_cafe, v_cat, v_name, v_desc, v_price::integer, v_img, v_av,
            coalesce((select max(sort) + 1 from public.menu_items where cafe_id = p_cafe and category_id = v_cat), 0))
    returning id into v_id;
  else
    update public.menu_items
       set sort = case when category_id = v_cat then sort
                       else coalesce((select max(sort) + 1 from public.menu_items where cafe_id = p_cafe and category_id = v_cat), 0) end,
           category_id = v_cat, name = v_name, description = v_desc, price = v_price::integer,
           image_path = v_img, available = v_av, updated_at = now()
     where id = (p_item ->> 'id')::bigint and cafe_id = p_cafe
     returning id into v_id;
    if v_id is null then raise exception 'الصنف غير موجود'; end if;
  end if;
  perform private.menu_ping(p_cafe);
  return v_id;
end;
$$;

-- حذف صنف: يرجّع مسار صورته
create or replace function public.menu_delete_item(p_cafe uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_img text;
begin
  perform private.menu_assert_edit(p_cafe);
  delete from public.menu_items where id = p_id and cafe_id = p_cafe returning image_path into v_img;
  if v_img is null then raise exception 'الصنف غير موجود'; end if;
  perform private.menu_ping(p_cafe);
  return v_img;
end;
$$;

-- «نفد» أو «متوفر»: أي عضو بالمقهى
create or replace function public.menu_set_available(p_cafe uuid, p_id bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.menu_can_view(p_cafe) then raise exception 'أداة المنيو غير مفعّلة لهذا المقهى'; end if;
  update public.menu_items set available = coalesce(p_on, true), updated_at = now() where id = p_id and cafe_id = p_cafe;
  if not found then raise exception 'الصنف غير موجود'; end if;
  perform private.menu_ping(p_cafe);
end;
$$;

-- الترتيب: p_kind = 'cat' للأقسام أو 'item' للأصناف، و p_ids بالترتيب الجديد
create or replace function public.menu_reorder(p_cafe uuid, p_kind text, p_ids bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.menu_assert_edit(p_cafe);
  if coalesce(array_length(p_ids, 1), 0) > 400 then raise exception 'القائمة طويلة'; end if;
  if p_kind = 'cat' then
    update public.menu_categories c set sort = x.ord from unnest(p_ids) with ordinality x(id, ord)
     where c.id = x.id and c.cafe_id = p_cafe;
  elsif p_kind = 'item' then
    update public.menu_items i set sort = x.ord from unnest(p_ids) with ordinality x(id, ord)
     where i.id = x.id and i.cafe_id = p_cafe;
  else
    raise exception 'نوع غير صالح';
  end if;
  perform private.menu_ping(p_cafe);
end;
$$;

-- لوغو المقهى: يرجّع المسار القديم ليحذفه التطبيق ('' = بدون لوغو)
create or replace function public.set_cafe_logo(p_cafe uuid, p_path text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  perform private.menu_assert_edit(p_cafe);
  p_path := coalesce(p_path, '');
  if p_path <> '' and p_path !~ ('^' || p_cafe::text || '/[a-z0-9-]{8,64}\.(webp|jpg|jpeg|png)$') then raise exception 'الصورة غير صالحة'; end if;
  select logo_url into v_old from public.cafes where id = p_cafe;
  update public.cafes set logo_url = p_path where id = p_cafe;
  perform private.menu_ping(p_cafe);
  return coalesce(v_old, '');
end;
$$;

-- نفس دالة 0004 + إشارة للمنيو الحي (الاسم واللون بيظهروا عند الزبون)
create or replace function public.update_my_cafe(p_cafe uuid, p_name text, p_color text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.member_role(p_cafe) is null or private.member_role(p_cafe) not in ('owner', 'manager') then
    raise exception 'هذه العملية للمالك أو المدير فقط';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'اسم المقهى غير صالح'; end if;
  if coalesce(p_color, '') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'اللون غير صالح'; end if;
  update public.cafes set name = btrim(p_name), brand_color = p_color where id = p_cafe;
  perform private.menu_ping(p_cafe);
end;
$$;

-- ---------------------------------------------------------
-- للزبون (بدون تسجيل دخول): المنيو بالرابط المختصر للمقهى
-- ---------------------------------------------------------
create or replace function public.public_menu(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_cafe public.cafes; v_on boolean;
begin
  select * into v_cafe from public.cafes where slug = lower(btrim(coalesce(p_slug, '')));
  if v_cafe.id is null then return jsonb_build_object('found', false); end if;
  select (s.modules ? 'menu') and private.sub_state(s.ends_at) in ('active', 'grace') into v_on
    from public.subscriptions s where s.cafe_id = v_cafe.id;
  if not coalesce(v_on, false) then
    return jsonb_build_object('found', true, 'open', false, 'cafe', jsonb_build_object('name', v_cafe.name));
  end if;
  return jsonb_build_object('found', true, 'open', true,
    'cafe', jsonb_build_object('id', v_cafe.id, 'name', v_cafe.name, 'logo', v_cafe.logo_url, 'color', v_cafe.brand_color),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
        'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'description', i.description,
                    'price', i.price, 'image', i.image_path, 'available', i.available) order by i.sort, i.id), '[]'::jsonb)
                  from public.menu_items i where i.category_id = c.id))
      order by c.sort, c.id) from public.menu_categories c where c.cafe_id = v_cafe.id), '[]'::jsonb));
end;
$$;

-- الصلاحيات
revoke all on function public.menu_admin(uuid), public.menu_save_category(uuid, bigint, text),
  public.menu_delete_category(uuid, bigint), public.menu_save_item(uuid, jsonb), public.menu_delete_item(uuid, bigint),
  public.menu_set_available(uuid, bigint, boolean), public.menu_reorder(uuid, text, bigint[]),
  public.set_cafe_logo(uuid, text), public.update_my_cafe(uuid, text, text), public.public_menu(text)
  from public, anon, authenticated;
grant execute on function public.menu_admin(uuid), public.menu_save_category(uuid, bigint, text),
  public.menu_delete_category(uuid, bigint), public.menu_save_item(uuid, jsonb), public.menu_delete_item(uuid, bigint),
  public.menu_set_available(uuid, bigint, boolean), public.menu_reorder(uuid, text, bigint[]),
  public.set_cafe_logo(uuid, text), public.update_my_cafe(uuid, text, text) to authenticated;
grant execute on function public.public_menu(text) to anon, authenticated;
