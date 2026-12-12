-- ملاحظة توثيق: هذه الهجرات طُبّقت على قاعدة البيانات مباشرة (2026-12-12)
-- pv_0059: orders.location jsonb + public.public_order_location(p_token, p_lat, p_lng, p_acc, p_note)
--          (سفري من الزبون فقط، خلال 15 دقيقة، مع تحقق من القيم) + order_json يعيد location في العرض الخاص بالموظفين فقط
-- pv_0060: public_place_order يقبل p_kind = 'counter' (من الكاونتر) بنفس شروط السفري (الاسم والجوال)
-- pv_0061: biz_hours.reserve_phone + public.schedule_reserve_phone_save(p_cafe, p_phone) للمالك/المدير
--          public_schedule يعيد reserve_phone، و table_res_list يعيد phone
-- pv_0062: public.public_loyalty_join(p_slug, p_phone, p_name): الزبون ينشئ بطاقته من صفحة الطلب
--          (رقم مسجّل سابقاً لا يُكشف رابطه، 60 تسجيلاً بالساعة حداً أعلى)
--          private.loy_move يبث 'changed' على القناة السرية card:<token> بعد كل ختم/مكافأة
alter table public.orders add column if not exists location jsonb;
alter table public.biz_hours add column if not exists reserve_phone text;
-- تعريفات الدوال الكاملة محفوظة في قاعدة البيانات؛ استخرجها بـ pg_get_functiondef عند الحاجة.
-- pv_0063: public.public_staff_project(p_code): «رمز المشروع» (آخر 6 خانات من الرابط) ← اسم المشروع وشعاره ولونه،
--          لتطبيق الموظفين الواحد. الدالة الطرفية pin-login أضيف لها action = 'claim' (تسجيل البريد وكلمة المرور لحساب الرمز).
