-- =========================================================
-- مواعيد الفتح والإغلاق + دفتر «مشغول / محجوز»
--  • biz_hours : ساعات الدوام الأسبوعية (اختيارية؛ بلا تفعيل يبقى المحل مفتوحاً دائماً)
--  • biz_blocks: فترات «مشغول» أو «موعد محجوز» يضيفها المالك أو المدير
--  • عند إغلاق المحل أو وجود فترة مشغول/محجوز يُقبل الطلب مع علامة «خارج الدوام»، ثم يحدد الزبون موعد حجز عبر public_order_book
-- المنطقة الزمنية: Asia/Damascus
-- =========================================================

create table if not exists public.biz_hours (
  cafe_id      uuid primary key references public.cafes(id) on delete cascade,
  enabled      boolean not null default false,
  weekly       jsonb   not null default '{}'::jsonb,   -- مفتاح اليوم 0=الأحد … 6=السبت ← {"open":"09:00","close":"23:00"} أو غيابه = مغلق
  updated_at   timestamptz not null default now()
);
create table if not exists public.biz_blocks (
  id          bigserial primary key,
  cafe_id     uuid not null references public.cafes(id) on delete cascade,
  kind        text not null check (kind in ('busy', 'booked')),
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  note        text not null default '' check (char_length(note) <= 120),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  removed     boolean not null default false,   -- إلغاء ناعم (لا حذف من القاعدة)
  check (ends_at > starts_at)
);
create index if not exists biz_blocks_cafe_time on public.biz_blocks (cafe_id, ends_at);

alter table public.biz_hours  enable row level security;
alter table public.biz_blocks enable row level security;
revoke all on public.biz_hours, public.biz_blocks from anon, authenticated;
revoke all on sequence public.biz_blocks_id_seq from anon, authenticated;

-- حالة المحل الآن
create or replace function private.sched_state(p_cafe uuid, p_at timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  h public.biz_hours; b public.biz_blocks;
  ln timestamp := p_at at time zone 'Asia/Damascus';
  k int; w jsonb; o time; c time; s timestamp; e timestamp;
  inside boolean := false; v_next timestamp; v_today jsonb;
  v_open boolean := true; v_reason text; v_until timestamptz; v_note text := ''; v_msg text; v_next_tz timestamptz;
begin
  select * into h from public.biz_hours where cafe_id = p_cafe;
  select * into b from public.biz_blocks where cafe_id = p_cafe and not removed and starts_at <= p_at and ends_at > p_at
    order by ends_at desc limit 1;
  if found then v_open := false; v_reason := b.kind; v_until := b.ends_at; v_note := b.note; end if;

  if h.cafe_id is not null and h.enabled then
    v_today := h.weekly -> (extract(dow from ln)::int)::text;
    if jsonb_typeof(v_today) is distinct from 'object' then v_today := null; end if;
    for k in -1..7 loop
      w := h.weekly -> (extract(dow from (ln::date + k))::int)::text;
      continue when jsonb_typeof(w) is distinct from 'object';
      o := (w ->> 'open')::time; c := (w ->> 'close')::time;
      s := (ln::date + k) + o;
      e := s + case when c > o then c - o else c - o + interval '1 day' end;
      if ln >= s and ln < e then inside := true; end if;
      if s > ln and v_next is null then v_next := s; end if;
    end loop;
    if v_next is not null then v_next_tz := v_next at time zone 'Asia/Damascus'; end if;
    if not inside and v_open then v_open := false; v_reason := 'closed'; v_until := v_next_tz; end if;
  end if;

  if not v_open then
    v_msg := case v_reason
      when 'closed' then 'المحل مغلق حالياً'
      when 'busy'   then 'المحل مشغول حالياً'
      else 'المحل محجوز حالياً بموعد' end;
    if v_until is not null then
      v_msg := v_msg || case when v_reason = 'closed' then '، يفتح ' else '، يعود لاستقبال الطلبات ' end
        || case when (v_until at time zone 'Asia/Damascus')::date = ln::date then 'اليوم' else 'غداً أو لاحقاً' end
        || ' الساعة ' || to_char(v_until at time zone 'Asia/Damascus', 'HH24:MI');
    end if;
  end if;

  return jsonb_build_object('enabled', coalesce(h.enabled, false), 'open', v_open, 'reason', v_reason,
    'until', v_until, 'note', v_note, 'next_open', v_next_tz, 'today', v_today, 'message', v_msg);
end;
$$;

-- للزبون: الحالة وساعات الدوام (بلا بيانات خاصة)
create or replace function public.public_schedule(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_cafe uuid; h public.biz_hours;
begin
  select id into v_cafe from public.cafes where slug = lower(btrim(coalesce(p_slug, '')));
  if v_cafe is null then return null; end if;
  select * into h from public.biz_hours where cafe_id = v_cafe;
  return private.sched_state(v_cafe) || jsonb_build_object('weekly', case when coalesce(h.enabled, false) then h.weekly else null end);
end;
$$;

-- للموظفين: الإعدادات والفترات القادمة
create or replace function public.schedule_get(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare h public.biz_hours;
begin
  if private.member_role(p_cafe) is null then raise exception 'غير مسموح'; end if;
  select * into h from public.biz_hours where cafe_id = p_cafe;
  return jsonb_build_object(
    'enabled', coalesce(h.enabled, false), 'weekly', coalesce(h.weekly, '{}'::jsonb),
    'state', private.sched_state(p_cafe),
    'can_edit', coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false),
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'starts_at', x.starts_at,
        'ends_at', x.ends_at, 'note', x.note) order by x.starts_at)
      from public.biz_blocks x where x.cafe_id = p_cafe and not x.removed and x.ends_at > now() - interval '1 day'), '[]'::jsonb));
end;
$$;

create or replace function public.schedule_save(p_cafe uuid, p_enabled boolean, p_weekly jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; w jsonb; v jsonb := '{}'::jsonb;
begin
  if not coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false) then
    raise exception 'تعديل المواعيد للمالك أو المدير فقط';
  end if;
  for k in select jsonb_object_keys(coalesce(p_weekly, '{}'::jsonb)) loop
    continue when k !~ '^[0-6]$';
    w := p_weekly -> k;
    continue when jsonb_typeof(w) is distinct from 'object';
    if (w ->> 'open') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or (w ->> 'close') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'صيغة الوقت غير صحيحة';
    end if;
    v := v || jsonb_build_object(k, jsonb_build_object('open', w ->> 'open', 'close', w ->> 'close'));
  end loop;
  insert into public.biz_hours (cafe_id, enabled, weekly, updated_at) values (p_cafe, coalesce(p_enabled, false), v, now())
  on conflict (cafe_id) do update set enabled = excluded.enabled, weekly = excluded.weekly, updated_at = now();
end;
$$;

create or replace function public.schedule_block_add(p_cafe uuid, p_kind text, p_starts timestamptz, p_ends timestamptz, p_note text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false) then
    raise exception 'تعديل المواعيد للمالك أو المدير فقط';
  end if;
  if p_kind not in ('busy', 'booked') then raise exception 'نوع الفترة غير صالح'; end if;
  if p_starts is null or p_ends is null or p_ends <= p_starts then raise exception 'وقت النهاية يجب أن يكون بعد البداية'; end if;
  if p_ends - p_starts > interval '31 days' then raise exception 'الفترة أطول من المسموح (٣١ يوماً)'; end if;
  if (select count(*) from public.biz_blocks where cafe_id = p_cafe and ends_at > now() and not removed) >= 300 then
    raise exception 'عدد الفترات القادمة كبير. ألغِ القديم أولاً';
  end if;
  insert into public.biz_blocks (cafe_id, kind, starts_at, ends_at, note)
  values (p_cafe, p_kind, p_starts, p_ends, left(btrim(coalesce(p_note, '')), 120)) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.schedule_block_delete(p_cafe uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false) then
    raise exception 'تعديل المواعيد للمالك أو المدير فقط';
  end if;
  update public.biz_blocks set removed = true where id = p_id and cafe_id = p_cafe;
end;
$$;

revoke all on function private.sched_state(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.public_schedule(text), public.schedule_get(uuid), public.schedule_save(uuid, boolean, jsonb),
  public.schedule_block_add(uuid, text, timestamptz, timestamptz, text), public.schedule_block_delete(uuid, bigint) from public, anon, authenticated;
grant execute on function public.public_schedule(text) to anon, authenticated;
grant execute on function public.schedule_get(uuid), public.schedule_save(uuid, boolean, jsonb),
  public.schedule_block_add(uuid, text, timestamptz, timestamptz, text), public.schedule_block_delete(uuid, bigint) to authenticated;

-- رفض الطلب من المنيو عند الإغلاق أو الانشغال
create or replace function public.public_place_order(p_slug text, p_kind text, p_table integer, p_name text, p_phone text, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cafe uuid; v_cfg public.order_settings; v_phone text := ''; v_o public.orders; v_s jsonb; v_note text := '';
begin
  select id into v_cafe from public.cafes where slug = lower(btrim(coalesce(p_slug, '')));
  if v_cafe is null or not private.orders_on(v_cafe) or not private.has_menu_public(v_cafe) then
    raise exception 'الطلب من المنيو غير متاح حالياً. اطلب من الموظف';
  end if;
  v_cfg := private.order_cfg(v_cafe);
  if not v_cfg.accepting then raise exception 'أوقف المقهى استقبال الطلبات من المنيو حالياً. اطلب من الموظف'; end if;

  v_s := private.sched_state(v_cafe);
  if not (v_s ->> 'open')::boolean then v_note := 'طلب خارج الدوام (' || (v_s ->> 'message') || ') - بانتظار موعد الحجز'; end if;

  if p_kind = 'table' then
    if p_table is null or p_table not between 1 and v_cfg.tables then
      raise exception 'رقم الطاولة غير معروف. امسح الرمز الموجود على طاولتك';
    end if;
    if private.table_off(v_cafe, p_table) then raise exception 'هذه الطاولة موقوفة حالياً. اطلب من الكاشير مباشرة'; end if;
    if (select count(*) from public.orders where cafe_id = v_cafe and kind = 'table' and table_no = p_table
          and status = 'new' and created_at > now() - interval '15 minutes') >= 3 then
      raise exception 'لديك طلبات لم تُقبل بعد. انتظر قليلاً أو نادِ الموظف';
    end if;
  elsif p_kind = 'takeaway' then
    if not v_cfg.takeaway then raise exception 'الطلب السفري من المنيو غير متاح حالياً. اطلب من الموظف'; end if;
    if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسمك'; end if;
    v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
    if v_phone !~ '^09[0-9]{8}$' then raise exception 'يجب أن يبدأ رقم الجوال بـ09 ويتكون من ١٠ أرقام'; end if;
    if (select count(*) from public.orders where cafe_id = v_cafe and customer_phone = v_phone
          and created_at > now() - interval '15 minutes') >= 3 then
      raise exception 'أرسلت طلبات كثيرة في وقت قصير. انتظر قليلاً أو اتصل بالمقهى';
    end if;
  else
    raise exception 'نوع الطلب غير صالح';
  end if;
  if (select count(*) from public.orders where cafe_id = v_cafe and source = 'customer'
        and created_at > now() - interval '10 minutes') >= 80 then
    raise exception 'يوجد ضغط في الطلبات حالياً. اطلب من الموظف مباشرة';
  end if;

  if not private.wifi_ok(v_cafe) then raise exception '%', private.wifi_msg(v_cafe); end if;
  v_o := private.create_order(v_cafe, p_kind, p_table, case when p_kind = 'takeaway' then p_name else '' end,
                              v_phone, v_note, p_lines, 'customer');
  return private.order_json(v_o.id, false) || jsonb_build_object('token', v_o.token, 'after_hours', v_note <> '');
end;
$$;

-- يحدد الزبون موعد حجز لطلبه المرسل خارج الدوام (بالرمز السري للطلب)
create or replace function public.public_order_book(p_token uuid, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_o public.orders; v_s jsonb; v_txt text;
begin
  select * into v_o from public.orders where token = p_token and source = 'customer';
  if not found or v_o.created_at < now() - interval '1 hour' or v_o.status <> 'new' then
    raise exception 'لا يمكن تحديد موعد لهذا الطلب';
  end if;
  if p_at is null or p_at < now() - interval '5 minutes' or p_at > now() + interval '14 days' then
    raise exception 'اختر موعداً خلال الأيام الأربعة عشر القادمة';
  end if;
  v_s := private.sched_state(v_o.cafe_id, p_at);
  if not (v_s ->> 'open')::boolean then
    raise exception 'هذا الموعد غير متاح (%). اختر وقتاً آخر', v_s ->> 'message';
  end if;
  v_txt := 'موعد الحجز: ' || to_char(p_at at time zone 'Asia/Damascus', 'YYYY-MM-DD HH24:MI');
  update public.orders set note = v_txt where id = v_o.id;
  return jsonb_build_object('book_at', p_at, 'note', v_txt);
end;
$$;
revoke all on function public.public_order_book(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.public_order_book(uuid, timestamptz) to anon, authenticated;
