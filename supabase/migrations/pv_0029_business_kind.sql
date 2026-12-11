-- =========================================================
-- pv_0029: نوع النشاط لكل عميل (برايم كاش يُباع لأنواع مختلفة من الأعمال)
-- مقهى، مطعم، محل تجاري، محل ورود وهدايا، مستودع، مدرسة أو معهد.
-- العملاء الحاليون كلهم مقاهٍ (القيمة الافتراضية). يغيّره مدير PrimeView فقط من صفحة الإعدادات،
-- ويُطبَّق على النشاط وفروعه معاً.
-- =========================================================

alter table public.cafes add column if not exists kind text not null default 'cafe';
alter table public.cafes drop constraint if exists cafes_kind_check;
alter table public.cafes add constraint cafes_kind_check
  check (kind in ('cafe', 'restaurant', 'shop', 'flowers', 'warehouse', 'school'));

-- حسابات المستخدم: نضيف نوع النشاط
create or replace function public.my_cafes()
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color, 'parent_id', c.parent_id, 'branch_label', c.branch_label,
      'kind', c.kind,
      'role', m.role, 'member_name', m.name,
      'modules', case when private.sub_state(s.ends_at) in ('active', 'grace') then s.modules else '{}'::jsonb end,
      'subscribed', coalesce(s.modules, '{}'::jsonb),
      'ends_at', s.ends_at, 'state', private.sub_state(s.ends_at), 'grace_days', private.grace_days()
    ) order by c.created_at), '[]'::jsonb)
  from public.cafe_members m
  join public.cafes c on c.id = m.cafe_id
  left join public.subscriptions s on s.cafe_id = c.id
  where m.user_id = auth.uid();
$$;

-- قائمة العملاء لمدير PrimeView: نضيف نوع النشاط والفرع الأم
create or replace function public.pv_list_cafes()
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'name', c.name, 'created_at', c.created_at, 'kind', c.kind, 'parent_id', c.parent_id,
      'owner', (select u.email from public.cafe_members m join auth.users u on u.id = m.user_id
                where m.cafe_id = c.id and m.role = 'owner' limit 1),
      'modules', coalesce(s.modules, '{}'::jsonb), 'ends_at', s.ends_at, 'state', private.sub_state(s.ends_at),
      'order_ref', (select o.ref from public.pv_orders o where o.id = s.order_id)
    ) order by s.ends_at nulls first), '[]'::jsonb)
    from public.cafes c left join public.subscriptions s on s.cafe_id = c.id);
end;
$$;

-- تغيير نوع النشاط (للنشاط وفروعه)
create or replace function public.pv_set_cafe_kind(p_cafe uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  if p_kind is null or p_kind not in ('cafe', 'restaurant', 'shop', 'flowers', 'warehouse', 'school') then
    raise exception 'نوع النشاط غير صالح';
  end if;
  update public.cafes set kind = p_kind where id = p_cafe or parent_id = p_cafe;
  if not found then raise exception 'النشاط غير موجود'; end if;
end;
$$;

revoke all on function public.pv_set_cafe_kind(uuid, text) from public, anon;
grant execute on function public.pv_set_cafe_kind(uuid, text) to authenticated;
