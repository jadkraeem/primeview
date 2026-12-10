-- =========================================================
-- pv_0022: فهارس للمفاتيح الخارجية (تنبيه الأداء في Supabase)
-- تُسرّع حذف المقهى أو المستخدم أو الصنف، والبحث بالروابط، ولا تغيّر أي بيانات.
-- =========================================================
create index if not exists activation_codes_cafe_idx     on public.activation_codes (cafe_id);
create index if not exists ai_usage_user_idx             on public.ai_usage (user_id);
create index if not exists expenses_created_by_idx       on public.expenses (created_by);
create index if not exists inv_moves_created_by_idx      on public.inv_moves (created_by);
create index if not exists inv_moves_material_cafe_idx   on public.inv_moves (material_id, cafe_id);
create index if not exists inv_recipes_cafe_idx          on public.inv_recipes (cafe_id);
create index if not exists inv_recipes_material_cafe_idx on public.inv_recipes (material_id, cafe_id);
create index if not exists loyalty_moves_by_user_idx     on public.loyalty_moves (by_user);
create index if not exists loyalty_moves_order_idx       on public.loyalty_moves (order_id);
create index if not exists menu_items_category_cafe_idx  on public.menu_items (category_id, cafe_id);
create index if not exists order_lines_item_idx          on public.order_lines (item_id);
create index if not exists orders_paid_by_idx            on public.orders (paid_by);
create index if not exists pv_content_updated_by_idx     on public.pv_content (updated_by);
create index if not exists shifts_closed_by_idx          on public.shifts (closed_by);
create index if not exists shifts_opened_by_idx          on public.shifts (opened_by);
create index if not exists staff_invites_created_by_idx  on public.staff_invites (created_by);
create index if not exists staff_invites_used_by_idx     on public.staff_invites (used_by);
create index if not exists subscriptions_order_idx       on public.subscriptions (order_id);
