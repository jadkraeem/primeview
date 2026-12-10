-- =========================================================
-- PrimeView — 0013: كاشير أسرع (المرحلة ٣ من ميزات ديلي دوز)
-- - سعر خاص لسطر بالطلب، وسطر يدوي (صنف مو بالمنيو بسعر بيكتبه الموظف).
--   المالك والمدير دايماً؛ الكاشير بس إذا المالك سمحله (order_settings.cashier_price).
--   الزبون من المنيو ما بيقدر أبداً. وكل سعر خاص بينكتب بسجل التتبع.
-- - نقل طلب لطاولة تانية (أو كاونتر/سفري)، ودمج طلبين مو مدفوعين بطلب واحد (فاتورة وحدة).
-- غير مدمّر: أعمدة جديدة ودوال بتنستبدل بنفس التوقيع. ما في حذف.
-- =========================================================

alter table public.order_settings add column if not exists cashier_price boolean not null default false;
alter table public.order_lines add column if not exists menu_price integer check (menu_price >= 0);   -- سعر المنيو وقت الطلب
alter table public.order_lines add column if not exists manual boolean not null default false;      -- سطر يدوي (مو من المنيو)
alter table public.orders add column if not exists merged_into bigint references public.orders (id) on delete set null;
create index if not exists orders_merged_into_idx on public.orders (merged_into) where merged_into is not null;

-- الأسطر القديمة كلها من المنيو بسعرها
update public.order_lines set menu_price = price where menu_price is null and not manual;

-- أي سطر من المنيو بينزاد (من أي مكان) بيحفظ سعر المنيو لحاله
create or replace function private.line_menu_price() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not new.manual and new.menu_price is null then new.menu_price := new.price; end if;
  return new;
end;
$$;
create or replace trigger order_lines_menu_price before insert on public.order_lines
  for each row execute function private.line_menu_price();

-- الإعدادات الافتراضية (لازم تنعاد لأنو صار في عمود جديد)
create or replace function private.order_cfg(p_cafe uuid) returns public.order_settings
language sql stable security definer set search_path = '' as $$
  select coalesce((select s from public.order_settings s where s.cafe_id = p_cafe),
                  row(p_cafe, 10, true, true, now(), false)::public.order_settings);
$$;

-- الطلب كـ JSON: صار فيه سعر المنيو والسطر اليدوي والدمج
create or replace function private.order_json(p_id bigint, p_private boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'no', o.no, 'kind', o.kind, 'table', o.table_no, 'name', o.customer_name,
      'phone', case when p_private then o.customer_phone else '' end, 'note', o.note, 'source', o.source,
      'status', o.status, 'total', o.total, 'created_at', o.created_at, 'ready_at', o.ready_at,
      'cancel_reason', o.cancel_reason,
      'paid', o.paid_at is not null, 'pay_method', case when p_private then o.pay_method end,
      'ticket_at', case when p_private then o.ticket_at end,
      'printed_at', case when p_private then o.printed_at end,
      'merged_into', case when p_private then (select m.no from public.orders m where m.id = o.merged_into) end,
      'card', case when p_private and o.loyalty_card_id is not null then
                (select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'stamped', o.loyalty_stamped)
                   from public.loyalty_cards c where c.id = o.loyalty_card_id) end,
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'price', l.price, 'qty', l.qty, 'note', l.note,
                  'menu_price', case when p_private then l.menu_price end, 'manual', l.manual) order by l.id), '[]'::jsonb)
                from public.order_lines l where l.order_id = o.id))
  from public.orders o where o.id = p_id;
$$;

-- إنشاء الطلب: الأسطر {id, qty, note, price?} أو {manual:true, name, price, qty, note}
-- السعر الخاص والسطر اليدوي بس من الموظف (p_source = 'staff')؛ الصلاحية بتنفحص بـ staff_place_order
create or replace function private.create_order(p_cafe uuid, p_kind text, p_table integer, p_name text, p_phone text,
  p_note text, p_lines jsonb, p_source text) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'Asia/Damascus')::date;
  v_no integer; v_total bigint := 0; v_o public.orders; r record; v_it public.menu_items; v_price bigint;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'الطلب فاضي. اختار أصناف من المنيو';
  end if;
  if jsonb_array_length(p_lines) > 30 then raise exception 'الطلب كبير كتير (أكتر من 30 صنف)'; end if;
  for r in select e from jsonb_array_elements(p_lines) e loop
    if jsonb_typeof(r.e) <> 'object' or coalesce(r.e->>'qty', '') !~ '^[0-9]{1,2}$' or (r.e->>'qty')::int not between 1 and 50
       or char_length(coalesce(r.e->>'note', '')) > 200
       or (r.e ? 'price' and coalesce(r.e->>'price', '') !~ '^[0-9]{1,9}$') then
      raise exception 'بيانات الطلب غير صالحة';
    end if;
    if (r.e ? 'price' or coalesce((r.e->>'manual')::boolean, false)) and p_source <> 'staff' then
      raise exception 'بيانات الطلب غير صالحة';
    end if;
    if coalesce((r.e->>'manual')::boolean, false) then
      if not r.e ? 'price' then raise exception 'اكتب سعر السطر اليدوي'; end if;
      if char_length(btrim(coalesce(r.e->>'name', ''))) not between 1 and 80 then raise exception 'اكتب اسم السطر اليدوي (لحد 80 حرف)'; end if;
      v_price := (r.e->>'price')::bigint;
    else
      if coalesce(r.e->>'id', '') !~ '^[0-9]{1,15}$' then raise exception 'بيانات الطلب غير صالحة'; end if;
      select * into v_it from public.menu_items where id = (r.e->>'id')::bigint and cafe_id = p_cafe;
      if v_it.id is null then raise exception 'في صنف ما عاد موجود بالمنيو. حدّث الصفحة وجرّب مرة ثانية'; end if;
      if not v_it.available then raise exception '«%» نفد هلق. شيله من الطلب وجرّب مرة ثانية', v_it.name; end if;
      v_price := coalesce((r.e->>'price')::bigint, v_it.price);
    end if;
    if v_price > 100000000 then raise exception 'السعر كبير كتير'; end if;
    v_total := v_total + v_price * (r.e->>'qty')::int;
  end loop;

  -- رقم الطلب اليومي: قفل للمقهى حتى ما يطلع رقمين متشابهين
  perform pg_advisory_xact_lock(hashtextextended('orders:' || p_cafe::text, 0));
  select coalesce(max(no), 0) + 1 into v_no from public.orders where cafe_id = p_cafe and day = v_day;

  insert into public.orders (cafe_id, day, no, kind, table_no, customer_name, customer_phone, note, source, total)
  values (p_cafe, v_day, v_no, p_kind, case when p_kind = 'table' then p_table end,
          left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40),
          coalesce(p_phone, ''), left(btrim(coalesce(p_note, '')), 200), p_source, v_total)
  returning * into v_o;

  insert into public.order_lines (order_id, item_id, name, price, qty, note, menu_price, manual)
  select v_o.id, i.id,
         case when coalesce((e->>'manual')::boolean, false) then left(regexp_replace(btrim(e->>'name'), '\s+', ' ', 'g'), 80) else i.name end,
         coalesce((e->>'price')::integer, i.price), (e->>'qty')::int, left(btrim(coalesce(e->>'note', '')), 200),
         case when coalesce((e->>'manual')::boolean, false) then null else i.price end,
         coalesce((e->>'manual')::boolean, false)
    from jsonb_array_elements(p_lines) with ordinality t(e, n)
    left join public.menu_items i on not coalesce((e->>'manual')::boolean, false) and i.id = (e->>'id')::bigint and i.cafe_id = p_cafe
   order by t.n;

  perform private.orders_ping(p_cafe, v_o.token, v_o.status);
  return v_o;
end;
$$;
revoke all on function private.create_order(uuid, text, integer, text, text, text, jsonb, text) from public;

-- الموظف بيقدر يغيّر السعر؟ (المالك والمدير دايماً، الكاشير بإذن)
create or replace function private.can_price(p_cafe uuid, p_role public.cafe_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_role in ('owner', 'manager') or (p_role = 'cashier' and (private.order_cfg(p_cafe)).cashier_price);
$$;
revoke all on function private.can_price(uuid, public.cafe_role) from public;

-- طلب من الكاونتر أو لطاولة (الموظف)
create or replace function public.staff_place_order(p_cafe uuid, p_kind text, p_table integer, p_name text,
  p_note text, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, true); v_o public.orders; v_parts text;
begin
  if v_role = 'kitchen' then raise exception 'إدخال الطلبات من الكاشير'; end if;
  if p_kind not in ('table', 'takeaway', 'counter') then raise exception 'نوع الطلب غير صالح'; end if;
  if p_kind = 'table' and (p_table is null or p_table not between 1 and 200) then raise exception 'اختار رقم الطاولة'; end if;
  if char_length(btrim(coalesce(p_name, ''))) > 40 then raise exception 'الاسم طويل'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 200 then raise exception 'الملاحظة طويلة'; end if;
  if jsonb_typeof(p_lines) = 'array' and exists (select 1 from jsonb_array_elements(p_lines) e
       where jsonb_typeof(e) = 'object' and (e ? 'price' or coalesce(e->>'manual', '') = 'true'))
     and not private.can_price(p_cafe, v_role) then
    raise exception 'تغيير السعر والسطر اليدوي بدهم إذن المالك. اطلب منه يفعّلهم من إعدادات الطلبات';
  end if;
  v_o := private.create_order(p_cafe, p_kind, p_table, p_name, '', p_note, p_lines, 'staff');
  -- سجل التتبع: كل سعر خاص أو سطر يدوي
  select string_agg(case when l.manual then 'سطر يدوي: ' || l.qty || '× ' || l.name || ' ' || private.fmt_money(l.price)
                         else l.name || ': ' || private.fmt_money(l.menu_price) || ' ← ' || private.fmt_money(l.price) end, ' · ' order by l.id)
    into v_parts from public.order_lines l where l.order_id = v_o.id and (l.manual or l.price <> l.menu_price);
  if v_parts is not null then
    perform private.audit(p_cafe, 'سعر خاص', 'طلب #' || v_o.no, left(v_parts, 900) || ' · الإجمالي ' || private.fmt_money(v_o.total));
  end if;
  return private.order_json(v_o.id, true);
end;
$$;

-- لوحة الطلبات: صار فيها إذن السعر للكاشير
create or replace function public.orders_board(p_cafe uuid, p_scope text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
        v_day date := (now() at time zone 'Asia/Damascus')::date; v_cfg public.order_settings := private.order_cfg(p_cafe);
begin
  if p_scope not in ('active', 'today') then raise exception 'نطاق غير صالح'; end if;
  return jsonb_build_object('role', v_role,
    'settings', jsonb_build_object('tables', v_cfg.tables, 'accepting', v_cfg.accepting, 'takeaway', v_cfg.takeaway,
                                   'cashier_price', v_cfg.cashier_price, 'can_price', private.can_price(p_cafe, v_role)),
    'orders', coalesce((select jsonb_agg(private.order_json(x.id, true) order by x.created_at)
      from (select o.id, o.created_at from public.orders o where o.cafe_id = p_cafe and (
              (p_scope = 'active' and o.status in ('new', 'preparing', 'ready'))
           or (p_scope = 'today' and o.day = v_day))
            order by o.created_at desc limit 300) x), '[]'::jsonb));
end;
$$;

-- إذن السعر الخاص للكاشير (المالك أو المدير)
create or replace function public.order_price_setting(p_cafe uuid, p_allow boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cfg public.order_settings := private.order_cfg(p_cafe);
begin
  perform private.orders_assert_staff(p_cafe, true);
  if not coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false) then
    raise exception 'إعدادات الطلبات للمالك أو المدير فقط';
  end if;
  insert into public.order_settings (cafe_id, tables, accepting, takeaway, cashier_price, updated_at)
  values (p_cafe, v_cfg.tables, v_cfg.accepting, v_cfg.takeaway, coalesce(p_allow, false), now())
  on conflict (cafe_id) do update set cashier_price = excluded.cashier_price, updated_at = now();
  if v_cfg.cashier_price is distinct from coalesce(p_allow, false) then
    perform private.audit(p_cafe, 'إعدادات', 'السعر الخاص للكاشير', case when p_allow then 'مسموح' else 'ممنوع' end);
  end if;
  perform private.orders_ping(p_cafe, null, null);
end;
$$;

-- ---------------------------------------------------------
-- نقل ودمج
-- ---------------------------------------------------------
create or replace function private.place_label(p_kind text, p_table integer) returns text
language sql immutable set search_path = '' as $$
  select case p_kind when 'table' then 'طاولة ' || p_table when 'takeaway' then 'سفري' else 'كاونتر' end;
$$;

-- نقل طلب لطاولة تانية (أو كاونتر/سفري)
create or replace function public.order_move(p_cafe uuid, p_id bigint, p_kind text, p_table integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, true); v_o public.orders;
begin
  if v_role = 'kitchen' then raise exception 'نقل الطلب من الكاشير'; end if;
  if p_kind not in ('table', 'takeaway', 'counter') then raise exception 'نوع الطلب غير صالح'; end if;
  if p_kind = 'table' and (p_table is null or p_table not between 1 and 200) then raise exception 'اختار رقم الطاولة'; end if;
  select * into v_o from public.orders where id = p_id and cafe_id = p_cafe for update;
  if v_o.id is null then raise exception 'الطلب مو موجود'; end if;
  if v_o.status = 'cancelled' then raise exception 'الطلب ملغى'; end if;
  if v_o.kind = p_kind and v_o.table_no is not distinct from (case when p_kind = 'table' then p_table end) then
    raise exception 'الطلب أصلاً هون';
  end if;
  update public.orders set kind = p_kind, table_no = case when p_kind = 'table' then p_table end, updated_at = now()
   where id = v_o.id;
  perform private.audit(p_cafe, 'نقل طلب', 'طلب #' || v_o.no,
    private.place_label(v_o.kind, v_o.table_no) || ' ← ' || private.place_label(p_kind, p_table));
  perform private.orders_ping(p_cafe, v_o.token, v_o.status);
  return private.order_json(v_o.id, true);
end;
$$;

-- دمج طلب بطلب تاني: أسطر الأول بتنتقل للتاني، والأول بيتسكّر «انضم للطلب #..»
create or replace function public.order_merge(p_cafe uuid, p_from bigint, p_into bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, true); f public.orders; t public.orders;
        v_total bigint; v_count integer; v_status public.order_status;
begin
  if v_role = 'kitchen' then raise exception 'دمج الطلبات من الكاشير'; end if;
  if p_from = p_into then raise exception 'اختار طلب تاني'; end if;
  -- قفل الطلبين بنفس الترتيب دايماً
  perform 1 from public.orders where id in (p_from, p_into) and cafe_id = p_cafe order by id for update;
  select * into f from public.orders where id = p_from and cafe_id = p_cafe;
  select * into t from public.orders where id = p_into and cafe_id = p_cafe;
  if f.id is null or t.id is null then raise exception 'الطلب مو موجود'; end if;
  if f.status = 'cancelled' or t.status = 'cancelled' then raise exception 'ما بيصير تدمج طلب ملغى'; end if;
  if f.paid_at is not null or t.paid_at is not null then raise exception 'ما بيصير تدمج طلب مدفوع'; end if;
  if exists (select 1 from public.approval_requests where cafe_id = p_cafe and order_id in (f.id, t.id) and status = 'pending') then
    raise exception 'في طلب موافقة لسا ناطر على واحد من الطلبين';
  end if;
  select count(*) into v_count from public.order_lines where order_id in (f.id, t.id);
  if v_count > 30 then raise exception 'الطلب بيصير كبير كتير (أكتر من 30 صنف)'; end if;

  update public.order_lines set order_id = t.id where order_id = f.id;
  update public.inv_moves set order_id = t.id where order_id = f.id;   -- المخزون المخصوم بينتقل مع الأسطر
  select coalesce(sum(price::bigint * qty), 0) into v_total from public.order_lines where order_id = t.id;
  v_status := least(f.status, t.status);
  update public.orders set total = v_total, status = v_status,
         ready_at = case when v_status in ('new', 'preparing') then null else ready_at end,
         note = left(concat_ws(' · ', nullif(t.note, ''), nullif(f.note, '')), 200),
         loyalty_card_id = coalesce(t.loyalty_card_id, f.loyalty_card_id),
         customer_name = case when t.customer_name = '' then f.customer_name else t.customer_name end,
         ticket_at = null, printed_at = null, updated_at = now()
   where id = t.id;
  update public.orders set status = 'cancelled', total = 0, merged_into = t.id,
         cancel_reason = left('انضم للطلب #' || t.no, 120), updated_at = now()
   where id = f.id;
  perform private.audit(p_cafe, 'دمج طلبات', 'طلب #' || f.no || ' ← #' || t.no,
    private.place_label(f.kind, f.table_no) || ' (' || private.fmt_money(f.total) || ') انضم إلى ' || private.place_label(t.kind, t.table_no)
    || ' · الإجمالي الجديد ' || private.fmt_money(v_total));
  perform private.orders_ping(p_cafe, f.token, 'cancelled');
  perform private.orders_ping(p_cafe, t.token, v_status);
  return private.order_json(t.id, true);
end;
$$;

-- سجل التتبع: الطلب المدموج ما بينكتب «إلغاء» (الدمج إله سطره)
create or replace function private.audit_orders() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' and new.merged_into is null then
    perform private.audit(new.cafe_id, 'إلغاء طلب', 'طلب #' || new.no,
      private.fmt_money(new.total) || case when old.paid_at is not null then ' · كان مدفوع' else '' end
      || case when new.cancel_reason <> '' then ' · السبب: ' || new.cancel_reason else '' end);
  end if;
  if old.paid_at is not null and new.paid_at is null and new.status <> 'cancelled' then
    perform private.audit(new.cafe_id, 'تراجع عن دفع', 'طلب #' || new.no, private.fmt_money(new.total));
  end if;
  return new;
end;
$$;

revoke all on function private.line_menu_price(), private.place_label(text, integer) from public;
revoke all on function public.order_price_setting(uuid, boolean), public.order_move(uuid, bigint, text, integer),
  public.order_merge(uuid, bigint, bigint) from public, anon;
grant execute on function public.order_price_setting(uuid, boolean), public.order_move(uuid, bigint, text, integer),
  public.order_merge(uuid, bigint, bigint) to authenticated;
