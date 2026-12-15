-- pv_0074: خصم بنسبة مع سبب عند تحصيل الفاتورة + عجلة الحظ في بطاقة الأختام.
-- الخصم: order_pay بمعاملين جديدين (النسبة والسبب). المالك والمدير دائماً، والكاشير إن سُمح له بالأسعار الخاصة،
--   أو أي أحد إن كانت النسبة جائزة عجلة الحظ لهذا الطلب. يُنقص الإجمالي ويُحفظ الخصم وسببه، والتراجع عن الدفع يعيده.
-- العجلة: عند اكتمال الأختام يلفّ الكاشير العجلة بدل المكافأة الثابتة. الجائزة تُختار في الخادم بأوزان يتحكم بها المالك:
--   خصم 10%، خصم 20%، صنف مجاني من المنيو (الأرخص أرجح، والغالي أقل احتمالاً)، ولفّة مجانية أخرى (اختيارية).

alter table public.orders add column if not exists discount bigint not null default 0;
alter table public.orders add column if not exists discount_pct numeric(5, 2);
alter table public.orders add column if not exists discount_reason text;
alter table public.orders add column if not exists wheel_pct integer;
alter table public.loyalty_cards add column if not exists free_spins integer not null default 0;

create table if not exists public.loyalty_wheel (
  cafe_id uuid primary key references public.cafes(id) on delete cascade,
  on_ boolean not null default false,
  w10 integer not null default 45 check (w10 between 0 and 100),
  w20 integer not null default 25 check (w20 between 0 and 100),
  w_item integer not null default 20 check (w_item between 0 and 100),
  spin_on boolean not null default true,
  w_spin integer not null default 10 check (w_spin between 0 and 100),
  item_max bigint check (item_max is null or item_max between 1 and 1000000000),
  updated_at timestamptz not null default now()
);
alter table public.loyalty_wheel enable row level security;
-- لا صلاحيات مباشرة: القراءة والكتابة عبر الدوال فقط

create or replace function private.wheel_cfg(p_cafe uuid)
returns public.loyalty_wheel language sql stable security definer set search_path = '' as $$
  select coalesce((select w from public.loyalty_wheel w where w.cafe_id = p_cafe),
                  row(p_cafe, false, 45, 25, 20, true, 10, null::bigint, now())::public.loyalty_wheel);
$$;

-- إعدادات العجلة للمالك والمدير (مع نص الأجزاء للعرض)
create or replace function public.wheel_get(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.loyalty_wheel;
begin
  perform private.loy_assert(p_cafe, false);
  w := private.wheel_cfg(p_cafe);
  return jsonb_build_object('on', w.on_, 'w10', w.w10, 'w20', w.w20, 'w_item', w.w_item, 'spin_on', w.spin_on, 'w_spin', w.w_spin, 'item_max', w.item_max);
end;
$$;

create or replace function public.wheel_save(p_cafe uuid, p_cfg jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_on boolean; a integer; b integer; c integer; d integer; v_spin boolean; v_max bigint;
begin
  perform private.loy_assert(p_cafe, true);
  if jsonb_typeof(p_cfg) is distinct from 'object' then raise exception 'إعدادات غير صالحة'; end if;
  v_on := coalesce((p_cfg ->> 'on')::boolean, false);
  v_spin := coalesce((p_cfg ->> 'spin_on')::boolean, false);
  a := (p_cfg ->> 'w10')::integer; b := (p_cfg ->> 'w20')::integer; c := (p_cfg ->> 'w_item')::integer; d := coalesce((p_cfg ->> 'w_spin')::integer, 0);
  if a is null or b is null or c is null or least(a, b, c, d) < 0 or greatest(a, b, c, d) > 100 then raise exception 'كل نسبة من 0 إلى 100'; end if;
  if a + b + c + (case when v_spin then d else 0 end) = 0 then raise exception 'اجعل نسبة واحدة على الأقل أكبر من صفر'; end if;
  v_max := nullif(p_cfg ->> 'item_max', '')::bigint;
  if v_max is not null and v_max not between 1 and 1000000000 then raise exception 'أعلى سعر للهدية غير صالح'; end if;
  insert into public.loyalty_wheel (cafe_id, on_, w10, w20, w_item, spin_on, w_spin, item_max, updated_at)
  values (p_cafe, v_on, a, b, c, v_spin, d, v_max, now())
  on conflict (cafe_id) do update set on_ = excluded.on_, w10 = excluded.w10, w20 = excluded.w20, w_item = excluded.w_item,
    spin_on = excluded.spin_on, w_spin = excluded.w_spin, item_max = excluded.item_max, updated_at = now();
  perform private.audit(p_cafe, 'بطاقة الولاء', 'عجلة الحظ', case when v_on then 'مفعّلة' else 'متوقفة' end
    || ' · 10%: ' || a || ' · 20%: ' || b || ' · هدية: ' || c || case when v_spin then ' · لفّة مجانية: ' || d else '' end);
  return public.wheel_get(p_cafe);
end;
$$;

-- لفّ العجلة لبطاقة (عند اكتمال الأختام أو بلفّة مجانية) مرتبطة بطلب غير مدفوع
create or replace function public.wheel_spin(p_cafe uuid, p_card bigint, p_order bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare w public.loyalty_wheel := private.wheel_cfg(p_cafe); v_cfg public.loyalty_settings := private.loy_cfg(p_cafe);
        v_c public.loyalty_cards; v_o public.orders; v_free boolean; v_r numeric; v_tot numeric;
        v_kind text; v_pct integer; v_item text; v_item_price bigint; v_note text;
begin
  perform private.loy_assert(p_cafe, false);
  if not w.on_ then raise exception 'عجلة الحظ غير مفعّلة'; end if;
  select * into v_c from public.loyalty_cards where id = p_card and cafe_id = p_cafe for update;
  if v_c.id is null then raise exception 'البطاقة غير موجودة'; end if;
  select * into v_o from public.orders where id = p_order and cafe_id = p_cafe for update;
  if v_o.id is null then raise exception 'الطلب غير موجود'; end if;
  if v_o.status = 'cancelled' or v_o.paid_at is not null then raise exception 'اللفّ يكون قبل الدفع، على طلب غير ملغى'; end if;
  v_free := v_c.free_spins > 0;
  if not v_free and v_c.stamps < v_cfg.needed then raise exception 'ما زال يحتاج إلى % ختم', v_cfg.needed - v_c.stamps; end if;

  v_tot := w.w10 + w.w20 + w.w_item + (case when w.spin_on then w.w_spin else 0 end);
  v_r := random() * v_tot;
  if v_r < w.w10 then v_kind := 'pct'; v_pct := 10;
  elsif v_r < w.w10 + w.w20 then v_kind := 'pct'; v_pct := 20;
  elsif v_r < w.w10 + w.w20 + w.w_item then v_kind := 'item';
  else v_kind := 'spin'; end if;

  if v_kind = 'item' then
    -- صنف عشوائي من كل المنيو: وزنه عكس سعره، فالغالي أقل احتمالاً
    select i.name, i.price into v_item, v_item_price from (
      select m.name, m.price, -ln(greatest(random(), 1e-12)) * m.price as k
        from public.menu_items m
       where m.cafe_id = p_cafe and m.available and not m.hidden and m.price > 0
         and (w.item_max is null or m.price <= w.item_max)) i
     order by i.k limit 1;
    if v_item is null then v_kind := 'pct'; v_pct := 10; end if;
  end if;

  v_note := 'عجلة الحظ: ' || (case v_kind when 'pct' then 'خصم ' || v_pct || '%' when 'item' then 'هدية «' || v_item || '»' else 'لفّة مجانية أخرى' end);
  if v_free then
    update public.loyalty_cards set free_spins = free_spins - 1 where id = v_c.id;
    perform private.loy_move(p_cafe, p_card, 'adjust', 0, p_order, 'لفّة مجانية · ' || v_note);
  else
    perform private.loy_move(p_cafe, p_card, 'redeem', -v_cfg.needed, p_order, v_note);
  end if;
  if v_kind = 'spin' then update public.loyalty_cards set free_spins = free_spins + 1 where id = v_c.id; end if;
  if v_kind = 'pct' then update public.orders set wheel_pct = greatest(coalesce(wheel_pct, 0), v_pct), updated_at = now() where id = v_o.id; end if;
  perform private.orders_ping(p_cafe, null, null);
  return jsonb_build_object('kind', v_kind, 'pct', v_pct, 'item', v_item, 'item_price', v_item_price, 'note', v_note,
    'segments', jsonb_build_array('خصم 10%', 'خصم 20%', 'هدية من المنيو') || (case when w.spin_on and w.w_spin > 0 then jsonb_build_array('لفّة مجانية') else '[]'::jsonb end),
    'card', private.loy_card_json(p_card, true) || jsonb_build_object('free_spins', (select free_spins from public.loyalty_cards where id = p_card)));
end;
$$;

-- الدفع مع خصم اختياري بنسبة وسبب
create or replace function public.order_pay(p_cafe uuid, p_id bigint, p_method text, p_pct numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role; v_s public.shifts; v_o public.orders; v_pct numeric := coalesce(p_pct, 0); v_reason text := btrim(coalesce(p_reason, '')); v_disc bigint := 0;
begin
  v_role := private.acc_assert(p_cafe);
  if coalesce(p_method, '') not in ('cash', 'card', 'transfer') then raise exception 'اختر طريقة الدفع'; end if;
  if v_pct < 0 or v_pct > 100 or v_pct <> round(v_pct, 2) then raise exception 'نسبة الخصم من 0 إلى 100'; end if;
  v_s := private.open_shift(p_cafe);
  if v_s.id is null then raise exception 'افتح وردية من «الصندوق» قبل القبض'; end if;
  select * into v_o from public.orders where id = p_id and cafe_id = p_cafe for update;
  if v_o.id is null then raise exception 'الطلب غير موجود'; end if;
  if v_o.status = 'cancelled' then raise exception 'الطلب ملغى'; end if;
  if v_o.paid_at is not null then raise exception 'الطلب مدفوع مسبقاً'; end if;
  if v_pct > 0 then
    if v_o.wheel_pct is not null and v_pct = v_o.wheel_pct then
      if v_reason = '' then v_reason := 'جائزة عجلة الحظ'; end if;
    elsif not (v_role in ('owner', 'manager') or private.can_price(p_cafe, v_role)) then
      raise exception 'الخصم للمالك والمدير، أو للكاشير إن سمح له المالك بالأسعار الخاصة';
    end if;
    if char_length(v_reason) not between 3 and 120 then raise exception 'اكتب سبب الخصم (3 أحرف على الأقل)'; end if;
    v_disc := round(v_o.total * v_pct / 100);
    perform private.audit(p_cafe, 'الدفع', 'خصم على الطلب #' || v_o.no,
      v_pct || '% = ' || v_disc || ' ل.س من ' || v_o.total || ' · السبب: ' || v_reason);
  end if;
  update public.orders set paid_at = now(), pay_method = p_method, paid_by = auth.uid(), shift_id = v_s.id, updated_at = now(),
         total = total - v_disc, discount = v_disc, discount_pct = (case when v_disc > 0 then v_pct end),
         discount_reason = (case when v_disc > 0 then left(v_reason, 120) end)
   where id = v_o.id;
  perform private.orders_ping(p_cafe, null, null);
  return private.order_json(v_o.id, true);
end;
$$;

create or replace function public.order_unpay(p_cafe uuid, p_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_o public.orders;
begin
  if private.acc_assert(p_cafe) not in ('owner', 'manager') then raise exception 'التراجع عن الدفع للمالك أو المدير'; end if;
  select * into v_o from public.orders where id = p_id and cafe_id = p_cafe for update;
  if v_o.id is null or v_o.paid_at is null then raise exception 'الطلب غير مدفوع'; end if;
  if not exists (select 1 from public.shifts where id = v_o.shift_id and closed_at is null) then
    raise exception 'أُغلقت وردية هذه الدفعة، فلا يمكن التراجع عنها';
  end if;
  -- يعود الإجمالي كما كان قبل الخصم
  update public.orders set paid_at = null, pay_method = null, paid_by = null, shift_id = null, updated_at = now(),
         total = total + discount, discount = 0, discount_pct = null, discount_reason = null
   where id = v_o.id;
  perform private.orders_ping(p_cafe, null, null);
  return private.order_json(v_o.id, true);
end;
$$;

create or replace function private.order_json(p_id bigint, p_private boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'no', o.no, 'kind', o.kind, 'table', o.table_no, 'table_label', private.table_name(o.cafe_id, o.table_no), 'name', o.customer_name,
      'phone', case when p_private then o.customer_phone else '' end, 'note', o.note, 'source', o.source,
      'status', o.status, 'total', o.total, 'created_at', o.created_at, 'ready_at', o.ready_at,
      'cancel_reason', o.cancel_reason,
      'location', case when p_private then o.location end,
      'paid', o.paid_at is not null, 'pay_method', case when p_private then o.pay_method end,
      'ticket_at', case when p_private then o.ticket_at end,
      'printed_at', case when p_private then o.printed_at end,
      'merged_into', case when p_private then (select m.no from public.orders m where m.id = o.merged_into) end,
      'discount', o.discount, 'discount_pct', o.discount_pct,
      'discount_reason', case when p_private then o.discount_reason end,
      'wheel_pct', case when p_private then o.wheel_pct end,
      'card', case when p_private and o.loyalty_card_id is not null then
                (select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'stamped', o.loyalty_stamped, 'stamps', c.stamps, 'free_spins', c.free_spins)
                   from public.loyalty_cards c where c.id = o.loyalty_card_id) end,
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'price', l.price, 'qty', l.qty, 'note', l.note,
                  'menu_price', case when p_private then l.menu_price end, 'manual', l.manual) order by l.id), '[]'::jsonb)
                from public.order_lines l where l.order_id = o.id))
  from public.orders o where o.id = p_id;
$$;

revoke all on function public.wheel_get(uuid) from public, anon;
revoke all on function public.wheel_save(uuid, jsonb) from public, anon;
revoke all on function public.wheel_spin(uuid, bigint, bigint) from public, anon;
revoke all on function public.order_pay(uuid, bigint, text, numeric, text) from public, anon;
grant execute on function public.wheel_get(uuid) to authenticated;
grant execute on function public.wheel_save(uuid, jsonb) to authenticated;
grant execute on function public.wheel_spin(uuid, bigint, bigint) to authenticated;
grant execute on function public.order_pay(uuid, bigint, text, numeric, text) to authenticated;

-- (pv_0074b) عدد اللفّات المجانية في بيانات البطاقة للموظفين فقط
create or replace function private.loy_card_json(p_card bigint, p_staff boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'name', c.name,
      'phone', case when p_staff then c.phone else '09••••' || right(c.phone, 4) end,
      'token', case when p_staff then c.token end,
      'stamps', c.stamps, 'earned', c.earned, 'rewards', c.rewards, 'created_at', c.created_at, 'last_at', c.last_at,
      'needed', s.needed, 'reward', case when p_staff then s.reward end, 'ready', c.stamps >= s.needed,
      'free_spins', case when p_staff then c.free_spins end)
  from public.loyalty_cards c cross join lateral private.loy_cfg(c.cafe_id) s where c.id = p_card;
$$;
