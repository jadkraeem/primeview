-- pv_0069: قفل اسم النشاط والشعار (يظهران في صفحة المنيو) مثل قفل اللون في pv_0068:
-- أول تغييرين مجانيان، ثم مرة كل 60 يوماً، ومدير PrimeView يفتح تغييراً إضافياً (مدفوعاً 3$).
-- عدّاد مستقل عن اللون. رفع أول شعار (حين لا يوجد شعار) لا يُحسب.

alter table public.cafes add column if not exists ident_changes integer not null default 0;
alter table public.cafes add column if not exists ident_changed_at timestamptz;
alter table public.cafes add column if not exists ident_extra integer not null default 0;

-- يستهلك تغييراً واحداً للاسم أو الشعار، أو يرفض إن كان مقفلاً
create or replace function private.ident_take(p_cafe uuid, p_what text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.cafes;
begin
  select * into v from public.cafes where id = p_cafe for update;
  if v.ident_extra > 0 then
    update public.cafes set ident_extra = ident_extra - 1 where id = p_cafe;
  elsif v.ident_changes >= 2 and v.ident_changed_at is not null and v.ident_changed_at > now() - interval '60 days' then
    raise exception 'لا يمكن تغيير % قبل %. للتغيير قبل الموعد تواصل مع برايم فيو.', p_what,
      to_char((v.ident_changed_at + interval '60 days') at time zone 'Asia/Damascus', 'YYYY-MM-DD');
  end if;
  update public.cafes set ident_changes = ident_changes + 1, ident_changed_at = now() where id = p_cafe;
end;
$$;
revoke all on function private.ident_take(uuid, text) from public, anon, authenticated;

create or replace function public.theme_state(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.cafes; v_next timestamptz; v_inext timestamptz;
begin
  if private.member_role(p_cafe) is null or private.member_role(p_cafe) not in ('owner', 'manager') then
    raise exception 'هذه العملية للمالك أو المدير فقط';
  end if;
  select * into v from public.cafes where id = p_cafe;
  if v.theme_extra <= 0 and v.theme_changes >= 2 and v.theme_changed_at is not null and v.theme_changed_at > now() - interval '60 days' then
    v_next := v.theme_changed_at + interval '60 days';
  end if;
  if v.ident_extra <= 0 and v.ident_changes >= 2 and v.ident_changed_at is not null and v.ident_changed_at > now() - interval '60 days' then
    v_inext := v.ident_changed_at + interval '60 days';
  end if;
  return jsonb_build_object('free_left', greatest(0, 2 - v.theme_changes), 'extra', v.theme_extra, 'next_at', v_next,
    'ident', jsonb_build_object('free_left', greatest(0, 2 - v.ident_changes), 'extra', v.ident_extra, 'next_at', v_inext));
end;
$$;

create or replace function public.update_my_cafe(p_cafe uuid, p_name text, p_color text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.cafes;
begin
  if private.member_role(p_cafe) is null or private.member_role(p_cafe) not in ('owner', 'manager') then
    raise exception 'هذه العملية للمالك أو المدير فقط';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'الاسم غير صالح'; end if;
  if coalesce(p_color, '') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'اللون غير صالح'; end if;
  select * into v from public.cafes where id = p_cafe for update;
  if btrim(p_name) <> v.name then
    perform private.ident_take(p_cafe, 'اسم النشاط');
    perform private.audit(p_cafe, 'الهوية', 'اسم النشاط', 'من ' || v.name || ' إلى ' || btrim(p_name));
  end if;
  if lower(coalesce(v.brand_color, '')) <> lower(p_color) then
    if v.theme_extra > 0 then
      update public.cafes set theme_extra = theme_extra - 1 where id = p_cafe;
    elsif v.theme_changes >= 2 and v.theme_changed_at is not null and v.theme_changed_at > now() - interval '60 days' then
      raise exception 'لا يمكن تغيير لون الهوية قبل %. للتغيير قبل الموعد تواصل مع برايم فيو.',
        to_char((v.theme_changed_at + interval '60 days') at time zone 'Asia/Damascus', 'YYYY-MM-DD');
    end if;
    update public.cafes set theme_changes = theme_changes + 1, theme_changed_at = now() where id = p_cafe;
    perform private.audit(p_cafe, 'الهوية', 'لون الهوية', 'من ' || coalesce(v.brand_color, '—') || ' إلى ' || p_color);
  end if;
  update public.cafes set name = btrim(p_name), brand_color = p_color where id = p_cafe;
  perform private.menu_ping(p_cafe);
end;
$$;

create or replace function public.set_cafe_logo(p_cafe uuid, p_path text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  perform private.menu_assert_edit(p_cafe);
  p_path := coalesce(p_path, '');
  if p_path <> '' and p_path !~ ('^' || p_cafe::text || '/[a-z0-9-]{8,64}\.(webp|jpg|jpeg|png)$') then raise exception 'الصورة غير صالحة'; end if;
  select logo_url into v_old from public.cafes where id = p_cafe;
  -- رفع أول شعار مجاني؛ تغييره أو حذفه يُحسب
  if coalesce(v_old, '') <> '' and coalesce(v_old, '') <> p_path then
    perform private.ident_take(p_cafe, 'الشعار');
    perform private.audit(p_cafe, 'الهوية', 'الشعار', case when p_path = '' then 'حُذف الشعار' else 'تغيّر الشعار' end);
  end if;
  update public.cafes set logo_url = p_path where id = p_cafe;
  perform private.menu_ping(p_cafe);
  return coalesce(v_old, '');
end;
$$;

-- مدير PrimeView: فتح تغيير إضافي واحد للاسم أو الشعار
create or replace function public.pv_ident_unlock(p_cafe uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  update public.cafes set ident_extra = least(ident_extra + 1, 5) where id = p_cafe returning ident_extra into v_n;
  if v_n is null then raise exception 'النشاط غير موجود'; end if;
  perform private.audit(p_cafe, 'الهوية', 'فتح تغيير إضافي للاسم أو الشعار', 'من إدارة برايم فيو');
  return v_n;
end;
$$;
revoke all on function public.pv_ident_unlock(uuid) from public, anon;
grant execute on function public.pv_ident_unlock(uuid) to authenticated;
