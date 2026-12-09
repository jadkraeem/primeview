-- =========================================================
-- PrimeView — 0009: بطاقة الولاء (المرحلة ٥، الوحدة 'loyalty')
-- كل زبون إلو بطاقة برقم جواله، وكل طلب مدفوع = ختم. لما تكمل الأختام (مثلاً ٨) بياخد مكافأته.
-- الختم بينحط لحاله لما ينقبض الطلب (trigger على الطلبات)، وبيرجع إذا انلغى الطلب أو انشال الدفع.
-- الزبون إلو رابط سرّي لبطاقته (رمز عشوائي)، بيشوف فيه أختامه، والمنيو بيتذكّر بطاقته
-- فطلباته من الجوال بتنربط فيها لحالها. ملصقات NFC ما بدها قاعدة (روابط المنيو نفسها).
-- غير مدمّر: جداول ودوال و trigger جديدة، وعمودين جداد بالطلبات، و order_json بنفس التوقيع.
-- =========================================================

create table if not exists public.loyalty_settings (
  cafe_id     uuid primary key references public.cafes (id) on delete cascade,
  needed      integer not null default 8 check (needed between 3 and 20),        -- كم ختم للمكافأة
  reward      text not null default 'مشروب ببلاش' check (char_length(reward) between 2 and 60),
  min_total   bigint not null default 0 check (min_total between 0 and 10000000), -- أقل قيمة طلب ليستاهل ختم
  updated_at  timestamptz not null default now()
);

create table if not exists public.loyalty_cards (
  id          bigint generated always as identity primary key,
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  token       uuid not null default gen_random_uuid() unique,                    -- رابط الزبون السرّي
  phone       text not null check (phone ~ '^09[0-9]{8}$'),
  name        text not null default '' check (char_length(name) <= 40),
  stamps      integer not null default 0 check (stamps >= 0),                     -- الأختام الحالية
  earned      integer not null default 0,                                         -- كل الأختام من الأول
  rewards     integer not null default 0 check (rewards >= 0),                    -- كم مكافأة أخد
  created_at  timestamptz not null default now(),
  last_at     timestamptz not null default now(),
  unique (cafe_id, phone)
);
create index if not exists loyalty_cards_cafe_last_idx on public.loyalty_cards (cafe_id, last_at desc);

create table if not exists public.loyalty_moves (
  id          bigint generated always as identity primary key,
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  card_id     bigint not null references public.loyalty_cards (id) on delete cascade,
  kind        text not null check (kind in ('stamp', 'unstamp', 'redeem', 'adjust')),
  delta       integer not null,
  order_id    bigint references public.orders (id) on delete set null,
  note        text not null default '' check (char_length(note) <= 200),
  by_user     uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists loyalty_moves_cafe_idx on public.loyalty_moves (cafe_id, created_at desc);
create index if not exists loyalty_moves_card_idx on public.loyalty_moves (card_id, created_at desc);

alter table public.orders add column if not exists loyalty_card_id bigint references public.loyalty_cards (id) on delete set null;
alter table public.orders add column if not exists loyalty_stamped boolean not null default false;
create index if not exists orders_loyalty_card_idx on public.orders (loyalty_card_id) where loyalty_card_id is not null;

alter table public.loyalty_settings enable row level security;
alter table public.loyalty_cards    enable row level security;
alter table public.loyalty_moves    enable row level security;
revoke all on public.loyalty_settings, public.loyalty_cards, public.loyalty_moves from anon, authenticated;

-- ---------------------------------------------------------
-- مساعدات
-- ---------------------------------------------------------
-- الوحدة مفعّلة (بدون شرط عضوية: للزبون وللـ trigger)
create or replace function private.loy_on(p_cafe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (s.modules ? 'loyalty') and private.sub_state(s.ends_at) in ('active', 'grace')
                   from public.subscriptions s where s.cafe_id = p_cafe), false);
$$;

create or replace function private.loy_cfg(p_cafe uuid) returns public.loyalty_settings
language sql stable security definer set search_path = '' as $$
  select coalesce((select s from public.loyalty_settings s where s.cafe_id = p_cafe),
                  row(p_cafe, 8, 'مشروب ببلاش', 0, now())::public.loyalty_settings);
$$;

-- عضو (مو مطبخ) والوحدة مفعّلة. p_boss = للمالك والمدير بس
create or replace function private.loy_assert(p_cafe uuid, p_boss boolean) returns public.cafe_role
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe);
begin
  if v_role is null then raise exception 'ما عندك صلاحية على هالمقهى'; end if;
  if not private.has_module(p_cafe, 'loyalty') then
    raise exception 'بطاقة الولاء مو مفعّلة أو الاشتراك منتهي (بياناتك محفوظة)';
  end if;
  if v_role = 'kitchen' then raise exception 'بطاقة الولاء للكاشير والإدارة'; end if;
  if p_boss and v_role not in ('owner', 'manager') then raise exception 'هالعملية للمالك أو المدير'; end if;
  return v_role;
end;
$$;

-- رقم الجوال: أرقام بس (والعربية بتتحوّل)، لازم 09xxxxxxxx
create or replace function private.loy_phone(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
begin
  v := regexp_replace(v, '[^0-9]', '', 'g');
  if v ~ '^9639[0-9]{8}$' then v := '0' || substr(v, 4); end if;
  if v !~ '^09[0-9]{8}$' then raise exception 'رقم الجوال لازم يبلّش بـ09 ويكون ١٠ أرقام'; end if;
  return v;
end;
$$;

-- الحركة الوحيدة اللي بتغيّر الأختام
create or replace function private.loy_move(p_cafe uuid, p_card bigint, p_kind text, p_delta integer, p_order bigint, p_note text)
returns public.loyalty_cards
language plpgsql security definer set search_path = '' as $$
declare v_c public.loyalty_cards;
begin
  update public.loyalty_cards
     set stamps = greatest(stamps + p_delta, 0),
         earned = earned + case when p_kind in ('stamp', 'unstamp', 'adjust') then p_delta else 0 end,
         rewards = rewards + case when p_kind = 'redeem' then 1 else 0 end,
         last_at = now()
   where id = p_card and cafe_id = p_cafe
  returning * into v_c;
  if v_c.id is null then return v_c; end if;
  insert into public.loyalty_moves (cafe_id, card_id, kind, delta, order_id, note, by_user)
  values (p_cafe, p_card, p_kind, p_delta, p_order, left(coalesce(p_note, ''), 200), auth.uid());
  return v_c;
end;
$$;

-- البطاقة كـ JSON. p_staff: فيها الرقم كامل ورمز الرابط
create or replace function private.loy_card_json(p_card bigint, p_staff boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'name', c.name,
      'phone', case when p_staff then c.phone else '09••••' || right(c.phone, 4) end,
      'token', case when p_staff then c.token end,
      'stamps', c.stamps, 'earned', c.earned, 'rewards', c.rewards, 'created_at', c.created_at, 'last_at', c.last_at,
      'needed', s.needed, 'reward', s.reward, 'ready', c.stamps >= s.needed)
  from public.loyalty_cards c cross join lateral private.loy_cfg(c.cafe_id) s where c.id = p_card;
$$;

-- الختم لحاله: طلب مدفوع (ومو ملغي) ومربوط ببطاقة = ختم واحد. إذا انشال الدفع أو انلغى أو تغيّرت البطاقة بيرجع.
-- إذا الطلب مو مربوط ببطاقة وفيه رقم جوال (سفري) وفي بطاقة بهالرقم: بينربط لحاله وقت الدفع.
create or replace function private.loy_on_order() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_keep boolean;
begin
  if not private.loy_on(new.cafe_id) then return new; end if;
  if new.loyalty_card_id is null and new.customer_phone <> '' and new.paid_at is not null and old.paid_at is null then
    select id into new.loyalty_card_id from public.loyalty_cards where cafe_id = new.cafe_id and phone = new.customer_phone;
  end if;
  v_keep := new.loyalty_card_id is not null and new.paid_at is not null and new.status <> 'cancelled';
  if old.loyalty_stamped and (not v_keep or new.loyalty_card_id is distinct from old.loyalty_card_id) then
    if old.loyalty_card_id is not null then
      perform private.loy_move(new.cafe_id, old.loyalty_card_id, 'unstamp', -1, new.id, 'رجوع ختم الطلب #' || new.no);
    end if;
    new.loyalty_stamped := false;
  end if;
  if v_keep and not new.loyalty_stamped and new.total >= (private.loy_cfg(new.cafe_id)).min_total then
    perform private.loy_move(new.cafe_id, new.loyalty_card_id, 'stamp', 1, new.id, 'الطلب #' || new.no);
    new.loyalty_stamped := true;
  end if;
  return new;
end;
$$;

drop trigger if exists loy_order_stamp on public.orders;
create trigger loy_order_stamp before update of paid_at, status, loyalty_card_id on public.orders
  for each row execute function private.loy_on_order();

-- الطلب مع أصنافه (بيستبدل نسخة pv_0007 بنفس التوقيع): زدنا البطاقة المربوطة
create or replace function private.order_json(p_id bigint, p_private boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'no', o.no, 'kind', o.kind, 'table', o.table_no, 'name', o.customer_name,
      'phone', case when p_private then o.customer_phone else '' end, 'note', o.note, 'source', o.source,
      'status', o.status, 'total', o.total, 'created_at', o.created_at, 'ready_at', o.ready_at,
      'cancel_reason', o.cancel_reason,
      'paid', o.paid_at is not null, 'pay_method', case when p_private then o.pay_method end,
      'card', case when p_private and o.loyalty_card_id is not null then
                (select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'stamped', o.loyalty_stamped)
                   from public.loyalty_cards c where c.id = o.loyalty_card_id) end,
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'price', l.price, 'qty', l.qty, 'note', l.note) order by l.id), '[]'::jsonb)
                from public.order_lines l where l.order_id = o.id))
  from public.orders o where o.id = p_id;
$$;

revoke all on function private.loy_on(uuid), private.loy_cfg(uuid), private.loy_assert(uuid, boolean), private.loy_phone(text),
  private.loy_move(uuid, bigint, text, integer, bigint, text), private.loy_card_json(bigint, boolean),
  private.loy_on_order(), private.order_json(bigint, boolean) from public;

-- ---------------------------------------------------------
-- للموظفين
-- ---------------------------------------------------------
-- شاشة الولاء: الإعدادات والأرقام، وللإدارة: الزبائن وسجل الحركات (الكاشير: حركات اليوم بس)
create or replace function public.loyalty_admin(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.loy_assert(p_cafe, false);
        v_boss boolean := v_role in ('owner', 'manager');
        v_cfg public.loyalty_settings := private.loy_cfg(p_cafe);
        v_month timestamptz := date_trunc('month', now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus';
        v_today timestamptz := date_trunc('day', now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus';
begin
  return jsonb_build_object('role', v_role,
    'settings', jsonb_build_object('needed', v_cfg.needed, 'reward', v_cfg.reward, 'min_total', v_cfg.min_total),
    'stats', jsonb_build_object(
      'cards', (select count(*) from public.loyalty_cards where cafe_id = p_cafe),
      'new_month', (select count(*) from public.loyalty_cards where cafe_id = p_cafe and created_at >= v_month),
      'stamps_month', (select coalesce(sum(delta), 0) from public.loyalty_moves where cafe_id = p_cafe and kind in ('stamp', 'unstamp') and created_at >= v_month),
      'rewards_month', (select count(*) from public.loyalty_moves where cafe_id = p_cafe and kind = 'redeem' and created_at >= v_month),
      'ready', (select count(*) from public.loyalty_cards where cafe_id = p_cafe and stamps >= v_cfg.needed)),
    'cards', case when v_boss then coalesce((select jsonb_agg(private.loy_card_json(c.id, true) order by c.last_at desc)
        from (select id, last_at from public.loyalty_cards where cafe_id = p_cafe order by last_at desc limit 300) c), '[]'::jsonb)
      else '[]'::jsonb end,
    'moves', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'delta', m.delta, 'note', m.note,
          'at', m.created_at, 'card', c.name, 'phone', c.phone, 'card_id', c.id,
          'by', coalesce((select coalesce(nullif(cm.name, ''), case cm.role when 'owner' then 'المالك' when 'manager' then 'المدير' else 'كاشير' end)
                            from public.cafe_members cm where cm.cafe_id = p_cafe and cm.user_id = m.by_user), case when m.by_user is null then 'الزبون' else '' end))
        order by m.created_at desc)
      from (select * from public.loyalty_moves where cafe_id = p_cafe and (v_boss or created_at >= v_today)
             order by created_at desc limit 80) m
      join public.loyalty_cards c on c.id = m.card_id), '[]'::jsonb));
end;
$$;

-- البحث بالرقم الكامل (الكاشير ما بيشوف قائمة كل الزبائن)
create or replace function public.loyalty_find(p_cafe uuid, p_phone text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform private.loy_assert(p_cafe, false);
  select id into v_id from public.loyalty_cards where cafe_id = p_cafe and phone = private.loy_phone(p_phone);
  return case when v_id is null then jsonb_build_object('found', false) else private.loy_card_json(v_id, true) end;
end;
$$;

-- بطاقة جديدة (إذا الرقم إلو بطاقة بترجع نفسها)
create or replace function public.loyalty_card_create(p_cafe uuid, p_phone text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_phone text; v_id bigint;
begin
  perform private.loy_assert(p_cafe, false);
  v_phone := private.loy_phone(p_phone);
  select id into v_id from public.loyalty_cards where cafe_id = p_cafe and phone = v_phone;
  if v_id is null then
    if (select count(*) from public.loyalty_cards where cafe_id = p_cafe) >= 20000 then
      raise exception 'وصلت للحد الأعلى للبطاقات. تواصل معنا';
    end if;
    insert into public.loyalty_cards (cafe_id, phone, name)
    values (p_cafe, v_phone, left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40))
    on conflict (cafe_id, phone) do nothing
    returning id into v_id;
    if v_id is null then select id into v_id from public.loyalty_cards where cafe_id = p_cafe and phone = v_phone; end if;
    perform private.orders_ping(p_cafe, null, null);
  end if;
  return private.loy_card_json(v_id, true);
end;
$$;

-- تعديل الاسم أو الرقم (المالك أو المدير)
create or replace function public.loyalty_card_update(p_cafe uuid, p_card bigint, p_name text, p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_phone text;
begin
  perform private.loy_assert(p_cafe, true);
  v_phone := private.loy_phone(p_phone);
  if exists (select 1 from public.loyalty_cards where cafe_id = p_cafe and phone = v_phone and id <> p_card) then
    raise exception 'هالرقم إلو بطاقة تانية';
  end if;
  update public.loyalty_cards set name = left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40), phone = v_phone
   where id = p_card and cafe_id = p_cafe;
  if not found then raise exception 'البطاقة مو موجودة'; end if;
  perform private.orders_ping(p_cafe, null, null);
  return private.loy_card_json(p_card, true);
end;
$$;

-- استلام المكافأة: بتنقص الأختام بعدد المطلوب
create or replace function public.loyalty_redeem(p_cafe uuid, p_card bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_cfg public.loyalty_settings := private.loy_cfg(p_cafe); v_c public.loyalty_cards;
begin
  perform private.loy_assert(p_cafe, false);
  select * into v_c from public.loyalty_cards where id = p_card and cafe_id = p_cafe for update;
  if v_c.id is null then raise exception 'البطاقة مو موجودة'; end if;
  if v_c.stamps < v_cfg.needed then
    raise exception 'لسا ناقصه % ختم للمكافأة', v_cfg.needed - v_c.stamps;
  end if;
  perform private.loy_move(p_cafe, p_card, 'redeem', -v_cfg.needed, null, v_cfg.reward);
  perform private.orders_ping(p_cafe, null, null);
  return private.loy_card_json(p_card, true);
end;
$$;

-- تعديل يدوي بالأختام مع سبب (المالك أو المدير)
create or replace function public.loyalty_adjust(p_cafe uuid, p_card bigint, p_delta integer, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c public.loyalty_cards;
begin
  perform private.loy_assert(p_cafe, true);
  if coalesce(p_delta, 0) = 0 or p_delta not between -50 and 50 then raise exception 'عدد الأختام بين -50 و 50'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 2 then raise exception 'اكتب السبب'; end if;
  select * into v_c from public.loyalty_cards where id = p_card and cafe_id = p_cafe for update;
  if v_c.id is null then raise exception 'البطاقة مو موجودة'; end if;
  if v_c.stamps + p_delta < 0 then raise exception 'البطاقة فيها % ختم بس', v_c.stamps; end if;
  perform private.loy_move(p_cafe, p_card, 'adjust', p_delta, null, btrim(p_note));
  perform private.orders_ping(p_cafe, null, null);
  return private.loy_card_json(p_card, true);
end;
$$;

-- ربط طلب ببطاقة (أو فكّه بـ null). إذا الطلب مدفوع بينحط الختم فوراً
create or replace function public.loyalty_attach(p_cafe uuid, p_order bigint, p_card bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.loy_assert(p_cafe, false); v_o public.orders;
begin
  select * into v_o from public.orders where id = p_order and cafe_id = p_cafe for update;
  if v_o.id is null then raise exception 'الطلب مو موجود'; end if;
  if v_o.status = 'cancelled' then raise exception 'الطلب ملغي'; end if;
  if p_card is not null and not exists (select 1 from public.loyalty_cards where id = p_card and cafe_id = p_cafe) then
    raise exception 'البطاقة مو موجودة';
  end if;
  if p_card is null and v_role not in ('owner', 'manager') and v_o.loyalty_stamped then
    raise exception 'فك بطاقة عن طلب مختوم للمالك أو المدير';
  end if;
  update public.orders set loyalty_card_id = p_card, updated_at = now() where id = v_o.id;
  perform private.orders_ping(p_cafe, null, null);
  return private.order_json(v_o.id, true);
end;
$$;

create or replace function public.loyalty_settings_save(p_cafe uuid, p_needed integer, p_reward text, p_min_total bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.loy_assert(p_cafe, true);
  if coalesce(p_needed, 0) not between 3 and 20 then raise exception 'عدد الأختام بين 3 و 20'; end if;
  if char_length(btrim(coalesce(p_reward, ''))) not between 2 and 60 then raise exception 'اكتب المكافأة (مثلاً: مشروب ببلاش)'; end if;
  if coalesce(p_min_total, -1) not between 0 and 10000000 then raise exception 'أقل قيمة للطلب غير صالحة'; end if;
  insert into public.loyalty_settings (cafe_id, needed, reward, min_total, updated_at)
  values (p_cafe, p_needed, btrim(p_reward), p_min_total, now())
  on conflict (cafe_id) do update set needed = excluded.needed, reward = excluded.reward, min_total = excluded.min_total, updated_at = now();
  perform private.orders_ping(p_cafe, null, null);
end;
$$;

-- ---------------------------------------------------------
-- للزبون (بدون تسجيل دخول): بالرمز السرّي بس
-- ---------------------------------------------------------
create or replace function public.public_loyalty_card(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_c public.loyalty_cards; v_cafe public.cafes;
begin
  select * into v_c from public.loyalty_cards where token = p_token;
  if v_c.id is null or not private.loy_on(v_c.cafe_id) then return jsonb_build_object('found', false); end if;
  select * into v_cafe from public.cafes where id = v_c.cafe_id;
  return private.loy_card_json(v_c.id, false) || jsonb_build_object('found', true,
    'cafe', jsonb_build_object('slug', v_cafe.slug, 'name', v_cafe.name, 'logo', v_cafe.logo_url, 'color', v_cafe.brand_color));
end;
$$;

-- الزبون بيربط طلبه (من المنيو) ببطاقته: لازم الرمزين، نفس المقهى، وطلب جديد مو مربوط
create or replace function public.public_loyalty_attach(p_card uuid, p_order uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_c public.loyalty_cards; v_o public.orders;
begin
  select * into v_c from public.loyalty_cards where token = p_card;
  if v_c.id is null or not private.loy_on(v_c.cafe_id) then return false; end if;
  select * into v_o from public.orders where token = p_order and cafe_id = v_c.cafe_id for update;
  if v_o.id is null or v_o.loyalty_card_id is not null or v_o.status = 'cancelled'
     or v_o.created_at < now() - interval '6 hours' then return false; end if;
  update public.orders set loyalty_card_id = v_c.id, updated_at = now() where id = v_o.id;
  perform private.orders_ping(v_c.cafe_id, null, null);
  return true;
end;
$$;

-- ---------------------------------------------------------
-- الصلاحيات
-- ---------------------------------------------------------
revoke all on function public.loyalty_admin(uuid), public.loyalty_find(uuid, text), public.loyalty_card_create(uuid, text, text),
  public.loyalty_card_update(uuid, bigint, text, text), public.loyalty_redeem(uuid, bigint), public.loyalty_adjust(uuid, bigint, integer, text),
  public.loyalty_attach(uuid, bigint, bigint), public.loyalty_settings_save(uuid, integer, text, bigint),
  public.public_loyalty_card(uuid), public.public_loyalty_attach(uuid, uuid) from public, anon, authenticated;
grant execute on function public.loyalty_admin(uuid), public.loyalty_find(uuid, text), public.loyalty_card_create(uuid, text, text),
  public.loyalty_card_update(uuid, bigint, text, text), public.loyalty_redeem(uuid, bigint), public.loyalty_adjust(uuid, bigint, integer, text),
  public.loyalty_attach(uuid, bigint, bigint), public.loyalty_settings_save(uuid, integer, text, bigint) to authenticated;
grant execute on function public.public_loyalty_card(uuid), public.public_loyalty_attach(uuid, uuid) to anon, authenticated;
