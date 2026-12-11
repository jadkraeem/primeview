-- =========================================================
-- pv_0032 — الباركود صار ميزة أساسية مجانية لكل الأنشطة (قرار المالك 2026-12-11)
-- 1) menu_set_barcode دون شرط وحدة «barcode».
-- 2) حذف «قارئ الباركود» من دليل أسعار الإضافات.
-- 3) إزالة الوحدة من اشتراك المقهى التجريبي (لم تعد مطلوبة).
-- =========================================================

create or replace function public.menu_set_barcode(p_cafe uuid, p_id bigint, p_code text)
returns void language plpgsql security definer set search_path to '' as $$
declare v_code text; v_other text;
begin
  perform private.menu_assert_edit(p_cafe);
  v_code := translate(btrim(coalesce(p_code, '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  if v_code = '' then v_code := null;
  elsif v_code !~ '^[0-9A-Za-z.-]{3,40}$' then raise exception 'الباركود غير صالح: أرقام وحروف إنجليزية فقط (3 إلى 40)';
  end if;
  if v_code is not null then
    select name into v_other from public.menu_items where cafe_id = p_cafe and barcode = v_code and id <> p_id;
    if v_other is not null then raise exception 'هذا الباركود مستخدم للصنف «%»', v_other; end if;
  end if;
  update public.menu_items set barcode = v_code, updated_at = now() where id = p_id and cafe_id = p_cafe;
  if not found then raise exception 'الصنف غير موجود'; end if;
  perform private.menu_ping(p_cafe);
end;
$$;
revoke all on function public.menu_set_barcode(uuid, bigint, text) from public, anon;
grant execute on function public.menu_set_barcode(uuid, bigint, text) to authenticated;

update public.pv_content
   set data = jsonb_set(data, '{primecash,addons}',
     coalesce((select jsonb_agg(x) from jsonb_array_elements(data #> '{primecash,addons}') x where x ->> 'id' <> 'barcode'), '[]'::jsonb))
 where id = 1;

update public.subscriptions set modules = modules - 'barcode' where modules ? 'barcode';
