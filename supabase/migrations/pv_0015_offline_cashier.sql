-- pv_0015: الكاشير دون إنترنت
-- كل طلب من نقطة البيع يحمل رقماً مرجعياً يولّده الجهاز (client_ref). إذا انقطع الإنترنت يُحفظ الطلب
-- على الجهاز ويُعاد إرساله لاحقاً بالرقم نفسه، فلا يُنشأ مرتين مهما تكررت المحاولة.
-- CREATE/ALTER فقط، دون حذف أي شيء.

alter table public.orders add column if not exists client_ref text;
create unique index if not exists orders_client_ref_uq on public.orders (cafe_id, client_ref) where client_ref is not null;

-- مثل staff_place_order تماماً (الصلاحيات والأسعار والتدقيق من الدالة نفسها)، مع:
--   p_ref: الرقم المرجعي من الجهاز. إذا وُجد طلب بالرقم نفسه يُعاد كما هو دون إنشاء جديد.
--   p_printed: طُبعت ورقة المطبخ على الجهاز أثناء الانقطاع، فلا تُطبع تلقائياً مرة ثانية.
create or replace function public.staff_place_order_ref(
  p_ref text, p_cafe uuid, p_kind text, p_table integer, p_name text, p_note text, p_lines jsonb, p_printed boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_o jsonb;
begin
  perform private.orders_assert_staff(p_cafe, true);
  if p_ref is null or p_ref !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'بيانات الطلب غير صالحة'; end if;
  select id into v_id from public.orders where cafe_id = p_cafe and client_ref = p_ref;
  if found then return private.order_json(v_id, true); end if;
  begin
    v_o := public.staff_place_order(p_cafe, p_kind, p_table, p_name, p_note, p_lines);
    v_id := (v_o->>'id')::bigint;
    update public.orders set client_ref = p_ref,
           ticket_at = case when coalesce(p_printed, false) then coalesce(ticket_at, now()) else ticket_at end
     where id = v_id;
  exception when unique_violation then
    -- محاولتان متزامنتان بالرقم نفسه: نُرجع الطلب الذي سبق
    select id into v_id from public.orders where cafe_id = p_cafe and client_ref = p_ref;
    if v_id is null then raise; end if;
  end;
  return private.order_json(v_id, true);
end $$;

revoke all on function public.staff_place_order_ref(text, uuid, text, integer, text, text, jsonb, boolean) from public, anon;
grant execute on function public.staff_place_order_ref(text, uuid, text, integer, text, text, jsonb, boolean) to authenticated;
