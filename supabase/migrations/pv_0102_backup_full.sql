-- النسخة الاحتياطية تشمل كل بيانات النشاط: الديون والموردين والصندوق والحجوزات والطلبات المسبقة والدوام والصلاحيات
create or replace function public.backup_export(p_cafe uuid)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_tables jsonb := '{}'::jsonb; v_name text; v jsonb;
  v_list text[] := array['cafe_members', 'subscriptions', 'menu_categories', 'menu_items', 'item_usd', 'fx_settings',
    'offers', 'cafe_events', 'menu_style', 'order_settings', 'call_settings', 'cafe_tables', 'wifi_settings',
    'orders', 'shifts', 'expenses', 'employees', 'salary_payments', 'hall_staff',
    'inv_materials', 'inv_recipes', 'inv_moves', 'loyalty_settings', 'loyalty_cards', 'loyalty_moves',
    'table_calls', 'approval_requests', 'print_log', 'audit_log',
    'drawer_moves', 'pc_customers', 'pc_ledger', 'pc_suppliers', 'pc_supplier_moves', 'pc_preorders',
    'pc_students', 'pc_fee_payments', 'table_reservations', 'biz_hours', 'biz_blocks', 'loyalty_wheel',
    'team_access', 'team_shift_defs', 'team_attendance', 'team_late_decisions'];
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'النسخة الاحتياطية للمالك فقط'; end if;
  foreach v_name in array v_list loop
    if to_regclass('public.' || v_name) is null then continue; end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(t) - ''token'' - ''pin_hash'' - ''code_hash''), ''[]''::jsonb) from public.%I t where t.cafe_id = $1', v_name)
      into v using p_cafe;
    v_tables := v_tables || jsonb_build_object(v_name, v);
  end loop;
  v_tables := v_tables || jsonb_build_object(
    'order_lines', (select coalesce(jsonb_agg(to_jsonb(l) order by l.id), '[]'::jsonb) from public.order_lines l
       join public.orders o on o.id = l.order_id where o.cafe_id = p_cafe),
    'cashier_perms', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from private.cashier_perms t where t.cafe_id = p_cafe),
    'member_perms', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from private.member_perms t where t.cafe_id = p_cafe));
  perform private.audit(p_cafe, 'نسخة احتياطية', 'تنزيل نسخة', '');
  return jsonb_build_object('format', 'primeview-backup', 'version', 1, 'created_at', now(),
    'cafe', (select to_jsonb(c) from public.cafes c where c.id = p_cafe),
    'tables', v_tables);
end;
$function$;
