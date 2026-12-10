-- =========================================================
-- PrimeView — 0010: المساعد الذكي (المرحلة الأخيرة، الوحدة 'ai')
-- عدّاد أسئلة يومي لكل موظف ولكل مقهى (حتى ما تطلع فاتورة الذكاء الاصطناعي فجأة).
-- الدالة ai_begin بتتنادى من سيرفر المساعد (Cloudflare Worker: primeview-assistant) بتوكن الموظف نفسه:
-- بتتأكد إنو عضو، وإنو الوحدة بالباقة، وإنو ما تعدّى الحد، وبترجع دوره وأدوات مقهاه.
-- الأرقام اللي بيجاوب عنها المساعد بتنجاب من نفس دوال الشاشات بصلاحيات الشخص، فما في وصول زيادة.
-- غير مدمّر: جدول ودالة جداد بس.
-- =========================================================

create table if not exists public.ai_usage (
  cafe_id   uuid not null references public.cafes (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  day       date not null,
  questions integer not null default 0 check (questions >= 0),
  primary key (cafe_id, user_id, day)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

-- بداية سؤال: الصلاحية + الحد اليومي (٤٠ سؤال للشخص، ٢٠٠ للمقهى)
create or replace function public.ai_begin(p_cafe uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe);
        v_day date := (now() at time zone 'Asia/Damascus')::date;
        v_mine integer; v_all integer; v_cafe public.cafes;
        c_user constant integer := 40; c_cafe constant integer := 200;
begin
  if v_role is null then raise exception 'ما عندك صلاحية على هالمقهى'; end if;
  if not private.has_module(p_cafe, 'ai') then
    raise exception 'المساعد الذكي مو ضمن باقة المقهى أو الاشتراك منتهي';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ai:' || p_cafe::text, 0));
  select coalesce(sum(questions), 0) into v_all from public.ai_usage where cafe_id = p_cafe and day = v_day;
  select coalesce(questions, 0) into v_mine from public.ai_usage where cafe_id = p_cafe and user_id = auth.uid() and day = v_day;
  v_mine := coalesce(v_mine, 0);
  if v_mine >= c_user then raise exception 'خلصت أسئلتك لليوم (% سؤال). بترجع بكرا، والتعليمات المكتوبة موجودة دائماً', c_user; end if;
  if v_all >= c_cafe then raise exception 'المقهى وصل لحد الأسئلة اليومي. بيرجع بكرا، والتعليمات المكتوبة موجودة دائماً'; end if;
  insert into public.ai_usage (cafe_id, user_id, day, questions) values (p_cafe, auth.uid(), v_day, 1)
  on conflict (cafe_id, user_id, day) do update set questions = public.ai_usage.questions + 1;
  select * into v_cafe from public.cafes where id = p_cafe;
  return jsonb_build_object('role', v_role, 'cafe', v_cafe.name,
    'name', coalesce((select nullif(name, '') from public.cafe_members where cafe_id = p_cafe and user_id = auth.uid()), ''),
    'modules', (select coalesce(jsonb_agg(k), '[]'::jsonb) from public.subscriptions s, jsonb_object_keys(s.modules) k
                 where s.cafe_id = p_cafe and private.has_module(p_cafe, k)),
    'left', c_user - v_mine - 1);
end;
$$;

revoke all on function public.ai_begin(uuid) from public, anon, authenticated;
grant execute on function public.ai_begin(uuid) to authenticated;
