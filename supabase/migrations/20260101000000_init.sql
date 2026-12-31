-- RockView: schema, row level security and server-side logic.
-- Replaces the old Express + MongoDB backend. Run with `supabase db push`
-- or paste into the Supabase SQL editor.


-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.districts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  district_number int not null unique check (district_number between 1 and 6),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.area_supervisors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  district_id uuid not null references public.districts (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.zonal_supervisors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  district_id uuid not null references public.districts (id),
  area_supervisor_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.cith_centres (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  area_supervisor_id uuid not null references public.area_supervisors (id),
  location text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row per auth user. Replaces the Mongo `User` collection (passwords live
-- in Supabase Auth, never here).
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  name text not null,
  phone text not null check (char_length(phone) >= 10),
  role text not null check (role in ('cith_centre', 'area_supervisor', 'zonal_supervisor', 'district_pastor', 'admin')),
  cith_centre_id uuid references public.cith_centres (id),
  area_supervisor_id uuid references public.area_supervisors (id),
  zonal_supervisor_id uuid references public.zonal_supervisors (id),
  district_id uuid references public.districts (id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A district / area / zone has at most one supervisor.
create unique index profiles_one_pastor_per_district on public.profiles (district_id) where role = 'district_pastor';
create unique index profiles_one_supervisor_per_area on public.profiles (area_supervisor_id) where role = 'area_supervisor';
create unique index profiles_one_supervisor_per_zone on public.profiles (zonal_supervisor_id) where role = 'zonal_supervisor';

create table public.weekly_reports (
  id uuid primary key default gen_random_uuid(),
  cith_centre_id uuid not null references public.cith_centres (id),
  week timestamptz not null,
  event_type text not null default 'regular_service' check (event_type in (
    'regular_service', 'singles_day', 'youth_day', 'womens_day', 'mens_day', 'harvest',
    'thanksgiving', 'special_crusade', 'baptism_service', 'communion_service', 'prayer_meeting', 'other')),
  event_description text,
  male int not null check (male >= 0),
  female int not null check (female >= 0),
  children int not null check (children >= 0),
  offerings numeric not null check (offerings >= 0),
  number_of_testimonies int not null check (number_of_testimonies >= 0),
  number_of_first_timers int not null check (number_of_first_timers >= 0),
  first_timers_followed_up int not null check (first_timers_followed_up >= 0),
  first_timers_converted_to_cith int not null check (first_timers_converted_to_cith >= 0),
  mode_of_meeting text not null check (mode_of_meeting in ('physical', 'virtual', 'hybrid')),
  remarks text,
  status text not null default 'pending' check (status in ('pending', 'area_approved', 'zonal_approved', 'district_approved', 'rejected')),
  submitted_by uuid constraint weekly_reports_submitted_by_fkey references public.profiles (id) on delete set null,
  submitted_at timestamptz not null default now(),
  area_approved_by uuid constraint weekly_reports_area_approved_by_fkey references public.profiles (id) on delete set null,
  area_approved_at timestamptz,
  zonal_approved_by uuid constraint weekly_reports_zonal_approved_by_fkey references public.profiles (id) on delete set null,
  zonal_approved_at timestamptz,
  district_approved_by uuid constraint weekly_reports_district_approved_by_fkey references public.profiles (id) on delete set null,
  district_approved_at timestamptz,
  rejection_reason text,
  rejected_by uuid constraint weekly_reports_rejected_by_fkey references public.profiles (id) on delete set null,
  rejected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cith_centre_id, week, event_type)
);
create index weekly_reports_centre_week on public.weekly_reports (cith_centre_id, week desc);
create index weekly_reports_status on public.weekly_reports (status);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient uuid not null references public.profiles (id) on delete cascade,
  sender uuid references public.profiles (id) on delete set null,
  title text not null,
  message text not null,
  type text not null default 'system' check (type in ('report_submitted', 'report_approved', 'report_rejected', 'system', 'message')),
  read boolean not null default false,
  action_url text,
  report_id uuid references public.weekly_reports (id) on delete cascade,
  message_id uuid,
  created_at timestamptz not null default now()
);
create index notifications_recipient on public.notifications (recipient, read, created_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null constraint messages_from_user_fkey references public.profiles (id) on delete cascade,
  to_user uuid not null constraint messages_to_user_fkey references public.profiles (id) on delete cascade,
  subject text not null default 'Chat Message',
  content text not null check (char_length(content) > 0),
  is_read boolean not null default false,
  read_at timestamptz,
  message_type text not null default 'chat' check (message_type in ('chat', 'email')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  category text not null default 'general' check (category in ('general', 'report', 'announcement', 'prayer_request', 'administrative')),
  reply_to uuid references public.messages (id) on delete set null,
  created_at timestamptz not null default now()
);
create index messages_pair on public.messages (from_user, to_user, created_at);
create index messages_unread on public.messages (to_user, is_read);

create table public.position_change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null constraint position_change_requests_user_id_fkey references public.profiles (id) on delete cascade,
  previous_role text not null,
  new_role text not null check (new_role in ('cith_centre', 'area_supervisor', 'zonal_supervisor', 'district_pastor')),
  target_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid constraint position_change_requests_reviewed_by_fkey references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- keep updated_at fresh
create function public.touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger touch before update on public.districts for each row execute function public.touch_updated_at();
create trigger touch before update on public.area_supervisors for each row execute function public.touch_updated_at();
create trigger touch before update on public.zonal_supervisors for each row execute function public.touch_updated_at();
create trigger touch before update on public.cith_centres for each row execute function public.touch_updated_at();
create trigger touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger touch before update on public.weekly_reports for each row execute function public.touch_updated_at();
create trigger touch before update on public.position_change_requests for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Helpers used by policies and RPCs
-- ---------------------------------------------------------------------------

create function public.current_user_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_user_role() = 'admin', false)
$$;

-- Can the signed-in user see data belonging to this centre?
create function public.can_access_centre(p_centre uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.profiles me
    join public.cith_centres c on c.id = p_centre
    join public.area_supervisors a on a.id = c.area_supervisor_id
    where me.id = auth.uid() and me.is_active and (
      me.role = 'admin'
      or (me.role = 'cith_centre' and me.cith_centre_id = c.id)
      or (me.role = 'area_supervisor' and me.area_supervisor_id = a.id)
      or (me.role = 'district_pastor' and me.district_id = a.district_id)
      or (me.role = 'zonal_supervisor' and exists (
        select 1 from public.zonal_supervisors z
        where z.id = me.zonal_supervisor_id and a.id = any (z.area_supervisor_ids)))
    )
  )
$$;

-- Is a position free? `p_exclude` lets an existing holder keep their own seat.
create function public.position_available(p_role text, p_target uuid, p_exclude uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_role
    when 'district_pastor' then not exists (select 1 from profiles where role = 'district_pastor' and district_id = p_target and id is distinct from p_exclude)
    when 'zonal_supervisor' then not exists (select 1 from profiles where role = 'zonal_supervisor' and zonal_supervisor_id = p_target and id is distinct from p_exclude)
    when 'area_supervisor' then not exists (select 1 from profiles where role = 'area_supervisor' and area_supervisor_id = p_target and id is distinct from p_exclude)
    when 'cith_centre' then (select count(*) from profiles where role = 'cith_centre' and cith_centre_id = p_target and id is distinct from p_exclude) < 2
    else false
  end
$$;
grant execute on function public.position_available(text, uuid, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Sign-up: create the profile from the metadata sent with auth.signUp()
-- ---------------------------------------------------------------------------

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_role text := meta ->> 'role';
  v_target uuid;
begin
  if v_role is null or v_role not in ('cith_centre', 'area_supervisor', 'zonal_supervisor', 'district_pastor') then
    raise exception 'A valid role is required to register';
  end if;

  v_target := case v_role
    when 'district_pastor' then nullif(meta ->> 'district_id', '')::uuid
    when 'zonal_supervisor' then nullif(meta ->> 'zonal_supervisor_id', '')::uuid
    when 'area_supervisor' then nullif(meta ->> 'area_supervisor_id', '')::uuid
    when 'cith_centre' then nullif(meta ->> 'cith_centre_id', '')::uuid
  end;
  if v_target is null then
    raise exception 'A position must be selected for role %', v_role;
  end if;
  if not public.position_available(v_role, v_target) then
    raise exception 'This position is not available';
  end if;

  insert into public.profiles (id, email, name, phone, role, district_id, zonal_supervisor_id, area_supervisor_id, cith_centre_id)
  values (
    new.id, lower(new.email), meta ->> 'name', meta ->> 'phone', v_role,
    case when v_role = 'district_pastor' then v_target end,
    case when v_role = 'zonal_supervisor' then v_target end,
    case when v_role = 'area_supervisor' then v_target end,
    case when v_role = 'cith_centre' then v_target end
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Non-admins may only edit their own name and phone.
create function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- auth.uid() is null for the SQL editor / service role: allow, so the first
  -- admin can be promoted by hand.
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.id <> old.id or new.email <> old.email or new.role <> old.role or new.is_active <> old.is_active
     or new.cith_centre_id is distinct from old.cith_centre_id
     or new.area_supervisor_id is distinct from old.area_supervisor_id
     or new.zonal_supervisor_id is distinct from old.zonal_supervisor_id
     or new.district_id is distinct from old.district_id then
    raise exception 'Only an admin can change role, assignment or status';
  end if;
  return new;
end $$;

create trigger guard before update on public.profiles
  for each row execute function public.guard_profile_update();

-- A centre may have two leaders at most.
create function public.enforce_centre_leader_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'cith_centre' and new.cith_centre_id is not null
     and not public.position_available('cith_centre', new.cith_centre_id, new.id) then
    raise exception 'This CITH centre already has the maximum number of leaders (2)';
  end if;
  return new;
end $$;

create trigger centre_leader_limit before insert or update on public.profiles
  for each row execute function public.enforce_centre_leader_limit();

-- ---------------------------------------------------------------------------
-- Reports: submit guard + notifications
-- ---------------------------------------------------------------------------

create function public.prepare_report_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid() and is_active;
  if me.id is null or me.role <> 'cith_centre' then
    raise exception 'Only CITH centres can submit reports';
  end if;
  if me.cith_centre_id is null then
    raise exception 'User not associated with any CITH centre';
  end if;
  new.cith_centre_id := me.cith_centre_id;
  new.submitted_by := me.id;
  new.submitted_at := now();
  new.status := 'pending';
  new.area_approved_by := null; new.area_approved_at := null;
  new.zonal_approved_by := null; new.zonal_approved_at := null;
  new.district_approved_by := null; new.district_approved_at := null;
  new.rejection_reason := null; new.rejected_by := null; new.rejected_at := null;
  return new;
end $$;

create trigger prepare_insert before insert on public.weekly_reports
  for each row execute function public.prepare_report_insert();

create function public.notify_users(
  p_recipients uuid[], p_sender uuid, p_title text, p_message text, p_type text, p_report uuid
) returns void language sql security definer set search_path = public as $$
  insert into public.notifications (recipient, sender, title, message, type, action_url, report_id)
  select distinct r, p_sender, p_title, p_message, p_type, '/reports/' || p_report, p_report
  from unnest(p_recipients) r
  where r is distinct from p_sender
$$;

create function public.on_report_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_centre public.cith_centres;
  v_area public.area_supervisors;
  v_actor uuid := auth.uid();
  v_area_users uuid[];
  v_zonal_users uuid[];
  v_pastor_users uuid[];
  v_admins uuid[];
  v_level text;
begin
  select * into v_centre from public.cith_centres where id = new.cith_centre_id;
  select * into v_area from public.area_supervisors where id = v_centre.area_supervisor_id;

  select coalesce(array_agg(id), '{}') into v_area_users from public.profiles
    where role = 'area_supervisor' and area_supervisor_id = v_area.id and is_active;
  select coalesce(array_agg(p.id), '{}') into v_zonal_users from public.profiles p
    join public.zonal_supervisors z on z.id = p.zonal_supervisor_id
    where p.role = 'zonal_supervisor' and p.is_active and v_area.id = any (z.area_supervisor_ids);
  select coalesce(array_agg(id), '{}') into v_pastor_users from public.profiles
    where role = 'district_pastor' and district_id = v_area.district_id and is_active;
  select coalesce(array_agg(id), '{}') into v_admins from public.profiles where role = 'admin' and is_active;

  if tg_op = 'INSERT' then
    perform public.notify_users(v_area_users, new.submitted_by, 'New Report Submitted',
      'A new weekly report has been submitted from ' || v_centre.name || ' and requires your approval.', 'report_submitted', new.id);
    perform public.notify_users(v_zonal_users, new.submitted_by, 'New Report in Your Zone',
      'A new weekly report has been submitted from ' || v_centre.name || ' in your zone.', 'report_submitted', new.id);
    perform public.notify_users(v_pastor_users, new.submitted_by, 'New Report in Your District',
      'A new weekly report has been submitted from ' || v_centre.name || ' in your district.', 'report_submitted', new.id);
    perform public.notify_users(v_admins, new.submitted_by, 'New Report Submitted',
      'A new weekly report has been submitted from ' || v_centre.name || '.', 'report_submitted', new.id);
    return new;
  end if;

  if new.status is not distinct from old.status then
    return new;
  end if;

  if new.status = 'rejected' then
    perform public.notify_users(array[new.submitted_by], v_actor, 'Report Rejected',
      'Your weekly report has been rejected. Reason: ' || coalesce(new.rejection_reason, ''), 'report_rejected', new.id);
    perform public.notify_users(v_area_users, v_actor, 'Report Rejected in Your Area',
      'A report from ' || v_centre.name || ' has been rejected. Reason: ' || coalesce(new.rejection_reason, ''), 'report_rejected', new.id);
    perform public.notify_users(v_admins, v_actor, 'Report Rejected',
      'A report from ' || v_centre.name || ' has been rejected.', 'report_rejected', new.id);
  elsif new.status in ('area_approved', 'zonal_approved', 'district_approved') then
    v_level := split_part(new.status, '_', 1);
    perform public.notify_users(array[new.submitted_by], v_actor, 'Report Approved',
      'Your weekly report has been ' || v_level || ' approved.', 'report_approved', new.id);
    if new.status = 'area_approved' then
      perform public.notify_users(v_zonal_users, v_actor, 'Report Pending Zonal Approval',
        'A report from ' || v_centre.name || ' has been area approved and is pending your approval.', 'report_submitted', new.id);
    elsif new.status = 'zonal_approved' then
      perform public.notify_users(v_pastor_users, v_actor, 'Report Pending Final Approval',
        'A report from ' || v_centre.name || ' has been zonal approved and is pending your final approval.', 'report_submitted', new.id);
    end if;
    perform public.notify_users(v_admins, v_actor, 'Report ' || v_level || ' Approved',
      'A report from ' || v_centre.name || ' has been ' || v_level || ' approved.', 'report_approved', new.id);
  end if;
  return new;
end $$;

create trigger report_notifications after insert or update of status on public.weekly_reports
  for each row execute function public.on_report_change();

-- ---------------------------------------------------------------------------
-- Report workflow RPCs
-- ---------------------------------------------------------------------------

create function public.approve_report(p_id uuid, p_level text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me public.profiles;
  r public.weekly_reports;
  v_area public.area_supervisors;
begin
  select * into me from public.profiles where id = auth.uid() and is_active;
  select * into r from public.weekly_reports where id = p_id;
  if r.id is null then raise exception 'Report not found'; end if;
  select a.* into v_area from public.cith_centres c join public.area_supervisors a on a.id = c.area_supervisor_id where c.id = r.cith_centre_id;

  if me.role = 'admin' then
    if p_level = 'district' or r.status = 'zonal_approved' then
      update public.weekly_reports set status = 'district_approved', district_approved_by = me.id, district_approved_at = now() where id = p_id;
    elsif p_level = 'zonal' or r.status = 'area_approved' then
      update public.weekly_reports set status = 'zonal_approved', zonal_approved_by = me.id, zonal_approved_at = now() where id = p_id;
    else
      update public.weekly_reports set status = 'area_approved', area_approved_by = me.id, area_approved_at = now() where id = p_id;
    end if;
  elsif me.role = 'area_supervisor' then
    if r.status <> 'pending' then raise exception 'Report is not in pending status'; end if;
    if v_area.id is distinct from me.area_supervisor_id then raise exception 'Not authorized to approve this report'; end if;
    update public.weekly_reports set status = 'area_approved', area_approved_by = me.id, area_approved_at = now() where id = p_id;
  elsif me.role = 'zonal_supervisor' then
    if r.status <> 'area_approved' then raise exception 'Report must be area approved first'; end if;
    if not exists (select 1 from public.zonal_supervisors z where z.id = me.zonal_supervisor_id and v_area.id = any (z.area_supervisor_ids)) then
      raise exception 'Not authorized to approve this report';
    end if;
    update public.weekly_reports set status = 'zonal_approved', zonal_approved_by = me.id, zonal_approved_at = now() where id = p_id;
  elsif me.role = 'district_pastor' then
    if r.status <> 'zonal_approved' then raise exception 'Report must be zonal approved first'; end if;
    if v_area.district_id is distinct from me.district_id then raise exception 'Not authorized to approve this report'; end if;
    update public.weekly_reports set status = 'district_approved', district_approved_by = me.id, district_approved_at = now() where id = p_id;
  else
    raise exception 'Not authorized to approve reports';
  end if;
  return p_id;
end $$;

create function public.reject_report(p_id uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me public.profiles;
  r public.weekly_reports;
  v_area public.area_supervisors;
begin
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Rejection reason is required'; end if;
  select * into me from public.profiles where id = auth.uid() and is_active;
  select * into r from public.weekly_reports where id = p_id;
  if r.id is null then raise exception 'Report not found'; end if;
  select a.* into v_area from public.cith_centres c join public.area_supervisors a on a.id = c.area_supervisor_id where c.id = r.cith_centre_id;

  if me.role = 'area_supervisor' then
    if r.status <> 'pending' then raise exception 'Report is not in pending status'; end if;
    if v_area.id is distinct from me.area_supervisor_id then raise exception 'Not authorized to reject this report'; end if;
  elsif me.role = 'zonal_supervisor' then
    if r.status <> 'area_approved' then raise exception 'Report is not area approved'; end if;
    if not exists (select 1 from public.zonal_supervisors z where z.id = me.zonal_supervisor_id and v_area.id = any (z.area_supervisor_ids)) then
      raise exception 'Not authorized to reject this report';
    end if;
  elsif me.role = 'district_pastor' then
    if r.status not in ('area_approved', 'zonal_approved') then raise exception 'Report is not awaiting district review'; end if;
    if v_area.district_id is distinct from me.district_id then raise exception 'Not authorized to reject this report'; end if;
  elsif me.role is distinct from 'admin' then
    raise exception 'Not authorized to reject reports';
  end if;

  update public.weekly_reports
    set status = 'rejected', rejection_reason = btrim(p_reason), rejected_by = me.id, rejected_at = now()
    where id = p_id;
  return p_id;
end $$;

-- Submitter edits their own report while it is still pending.
create function public.update_own_report(
  p_id uuid, p_event_type text, p_event_description text,
  p_male int, p_female int, p_children int, p_offerings numeric, p_testimonies int,
  p_first_timers int, p_followed_up int, p_converted int, p_mode text, p_remarks text
) returns uuid language plpgsql security definer set search_path = public as $$
declare r public.weekly_reports;
begin
  select * into r from public.weekly_reports where id = p_id;
  if r.id is null then raise exception 'Report not found'; end if;
  if r.submitted_by <> auth.uid() then raise exception 'Only the original submitter can update this report'; end if;
  if r.status <> 'pending' then raise exception 'Cannot update report that has been reviewed'; end if;
  update public.weekly_reports set
    event_type = p_event_type, event_description = p_event_description,
    male = p_male, female = p_female, children = p_children, offerings = p_offerings,
    number_of_testimonies = p_testimonies, number_of_first_timers = p_first_timers,
    first_timers_followed_up = p_followed_up, first_timers_converted_to_cith = p_converted,
    mode_of_meeting = p_mode, remarks = p_remarks
  where id = p_id;
  return p_id;
end $$;

-- Admin: edit content and force the workflow to a given level.
create function public.admin_edit_report(
  p_id uuid, p_event_type text, p_event_description text,
  p_male int, p_female int, p_children int, p_offerings numeric, p_testimonies int,
  p_first_timers int, p_followed_up int, p_converted int, p_mode text, p_remarks text,
  p_target_level text, p_reset_approvals boolean
) returns uuid language plpgsql security definer set search_path = public as $$
declare r public.weekly_reports;
begin
  if not public.is_admin() then raise exception 'Only admins can use this function'; end if;
  select * into r from public.weekly_reports where id = p_id;
  if r.id is null then raise exception 'Report not found'; end if;

  update public.weekly_reports set
    event_type = coalesce(p_event_type, event_type),
    event_description = coalesce(p_event_description, event_description),
    male = coalesce(p_male, male), female = coalesce(p_female, female), children = coalesce(p_children, children),
    offerings = coalesce(p_offerings, offerings), number_of_testimonies = coalesce(p_testimonies, number_of_testimonies),
    number_of_first_timers = coalesce(p_first_timers, number_of_first_timers),
    first_timers_followed_up = coalesce(p_followed_up, first_timers_followed_up),
    first_timers_converted_to_cith = coalesce(p_converted, first_timers_converted_to_cith),
    mode_of_meeting = coalesce(p_mode, mode_of_meeting), remarks = coalesce(p_remarks, remarks)
  where id = p_id;

  if p_reset_approvals then
    update public.weekly_reports set
      area_approved_by = null, area_approved_at = null, zonal_approved_by = null, zonal_approved_at = null,
      district_approved_by = null, district_approved_at = null,
      rejected_by = null, rejected_at = null, rejection_reason = null
    where id = p_id;
  end if;

  if p_target_level = 'pending' then
    update public.weekly_reports set status = 'pending' where id = p_id;
  elsif p_target_level = 'area' then
    update public.weekly_reports set status = 'area_approved', area_approved_by = auth.uid(), area_approved_at = now() where id = p_id;
  elsif p_target_level = 'zonal' then
    update public.weekly_reports set status = 'zonal_approved', area_approved_by = auth.uid(), area_approved_at = now(),
      zonal_approved_by = auth.uid(), zonal_approved_at = now() where id = p_id;
  elsif p_target_level = 'district' then
    update public.weekly_reports set status = 'district_approved', area_approved_by = auth.uid(), area_approved_at = now(),
      zonal_approved_by = auth.uid(), zonal_approved_at = now(), district_approved_by = auth.uid(), district_approved_at = now() where id = p_id;
  end if;
  return p_id;
end $$;

-- Aggregates run as the caller, so row level security scopes them by role.
create function public.report_summary(p_start timestamptz default null, p_end timestamptz default null)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'totalMale', coalesce(sum(male), 0),
    'totalFemale', coalesce(sum(female), 0),
    'totalChildren', coalesce(sum(children), 0),
    'totalOfferings', coalesce(sum(offerings), 0),
    'totalTestimonies', coalesce(sum(number_of_testimonies), 0),
    'totalFirstTimers', coalesce(sum(number_of_first_timers), 0),
    'totalFirstTimersFollowedUp', coalesce(sum(first_timers_followed_up), 0),
    'totalFirstTimersConverted', coalesce(sum(first_timers_converted_to_cith), 0),
    'totalReports', count(*)
  )
  from public.weekly_reports
  where status = 'district_approved'
    and (p_start is null or week >= p_start)
    and (p_end is null or week <= p_end)
$$;

create function public.report_stats() returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'total', count(*),
    'pending', count(*) filter (where status = 'pending'),
    'area_approved', count(*) filter (where status = 'area_approved'),
    'zonal_approved', count(*) filter (where status = 'zonal_approved'),
    'district_approved', count(*) filter (where status = 'district_approved'),
    'rejected', count(*) filter (where status = 'rejected')
  ) from public.weekly_reports
$$;

-- ---------------------------------------------------------------------------
-- User administration
-- ---------------------------------------------------------------------------

create function public.user_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not authorized'; end if;
  return jsonb_build_object(
    'total', (select count(*) from profiles),
    'active', (select count(*) from profiles where is_active),
    'inactive', (select count(*) from profiles where not is_active),
    'byRole', coalesce((
      select jsonb_agg(jsonb_build_object('_id', role, 'count', n, 'active', a, 'inactive', n - a) order by role)
      from (select role, count(*) n, count(*) filter (where is_active) a from profiles group by role) s
    ), '[]'::jsonb)
  );
end $$;

create function public.admin_update_user_role(p_id uuid, p_role text, p_target uuid, p_phone text default null)
returns void language plpgsql security definer set search_path = public as $$
declare u public.profiles; v_phone text;
begin
  if not public.is_admin() then raise exception 'Not authorized'; end if;
  select * into u from public.profiles where id = p_id;
  if u.id is null then raise exception 'User not found'; end if;
  if p_role not in ('cith_centre', 'area_supervisor', 'zonal_supervisor', 'district_pastor', 'admin') then
    raise exception 'Invalid role';
  end if;
  v_phone := btrim(coalesce(nullif(p_phone, ''), u.phone));
  if v_phone is null or v_phone = '' then raise exception 'Phone number is required'; end if;
  if u.role = 'admin' and p_role <> 'admin' and (select count(*) from profiles where role = 'admin') <= 1 then
    raise exception 'Cannot change the role of the only admin account';
  end if;
  if p_target is not null and p_role <> 'admin' and not public.position_available(p_role, p_target, p_id) then
    raise exception 'This position is not available';
  end if;
  update public.profiles set
    role = p_role, phone = v_phone,
    district_id = case when p_role = 'district_pastor' then p_target end,
    zonal_supervisor_id = case when p_role = 'zonal_supervisor' then p_target end,
    area_supervisor_id = case when p_role = 'area_supervisor' then p_target end,
    cith_centre_id = case when p_role = 'cith_centre' then p_target end
  where id = p_id;
end $$;

create function public.admin_delete_user(p_id uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
declare u public.profiles;
begin
  if not public.is_admin() then raise exception 'Not authorized'; end if;
  select * into u from public.profiles where id = p_id;
  if u.id is null then raise exception 'User not found'; end if;
  if u.id = auth.uid() then raise exception 'You cannot delete your own account'; end if;
  if u.role = 'admin' and (select count(*) from profiles where role = 'admin') <= 1 then
    raise exception 'Cannot delete the only admin account';
  end if;
  delete from auth.users where id = p_id;   -- cascades to profiles
end $$;

create function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare u public.profiles;
begin
  select * into u from public.profiles where id = auth.uid();
  if u.id is null then raise exception 'User not found'; end if;
  if u.role = 'admin' and (select count(*) from profiles where role = 'admin') <= 1 then
    raise exception 'Cannot delete the only admin account';
  end if;
  delete from auth.users where id = u.id;
end $$;

create function public.approve_position_request(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare req public.position_change_requests;
begin
  if not public.is_admin() then raise exception 'Not authorized'; end if;
  select * into req from public.position_change_requests where id = p_id;
  if req.id is null then raise exception 'Request not found'; end if;
  if req.status <> 'pending' then raise exception 'Request has already been processed'; end if;
  if not public.position_available(req.new_role, req.target_id, req.user_id) then
    raise exception 'Position is no longer available';
  end if;
  update public.profiles set
    role = req.new_role,
    district_id = case when req.new_role = 'district_pastor' then req.target_id end,
    zonal_supervisor_id = case when req.new_role = 'zonal_supervisor' then req.target_id end,
    area_supervisor_id = case when req.new_role = 'area_supervisor' then req.target_id end,
    cith_centre_id = case when req.new_role = 'cith_centre' then req.target_id end
  where id = req.user_id;
  update public.position_change_requests set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now() where id = p_id;
end $$;

create function public.reject_position_request(p_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare req public.position_change_requests;
begin
  if not public.is_admin() then raise exception 'Not authorized'; end if;
  select * into req from public.position_change_requests where id = p_id;
  if req.id is null then raise exception 'Request not found'; end if;
  if req.status <> 'pending' then raise exception 'Request has already been processed'; end if;
  update public.position_change_requests
    set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), rejection_reason = p_reason
    where id = p_id;
end $$;

-- ---------------------------------------------------------------------------
-- Messaging
-- ---------------------------------------------------------------------------

create function public.get_conversations() returns jsonb
language sql stable set search_path = public as $$
  with mine as (
    select m.*, case when m.from_user = auth.uid() then m.to_user else m.from_user end as other
    from public.messages m
    where m.from_user = auth.uid() or m.to_user = auth.uid()
  ), last_msg as (
    select distinct on (other) other, content, created_at, is_read from mine order by other, created_at desc
  ), unread as (
    select other, count(*) n from mine where to_user = auth.uid() and not is_read group by other
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    '_id', p.id, 'name', p.name, 'email', p.email, 'role', p.role,
    'lastMessage', jsonb_build_object('content', l.content, 'createdAt', l.created_at, 'isRead', l.is_read),
    'unreadCount', coalesce(u.n, 0)
  ) order by l.created_at desc), '[]'::jsonb)
  from last_msg l
  join public.profiles p on p.id = l.other
  left join unread u on u.other = l.other
$$;

create function public.mark_messages_read(p_from uuid default null, p_ids uuid[] default null)
returns void language sql security definer set search_path = public as $$
  update public.messages set is_read = true, read_at = now()
  where to_user = auth.uid() and not is_read
    and (p_ids is null or id = any (p_ids))
    and (p_from is null or from_user = p_from)
$$;

-- ---------------------------------------------------------------------------
-- Public (signed-out) lookups for the registration form. Names only: no
-- emails or phone numbers are exposed to anonymous visitors.
-- ---------------------------------------------------------------------------

create function public.public_districts() returns table (
  id uuid, name text, district_number int, description text, assigned_name text
) language sql stable security definer set search_path = public as $$
  select d.id, d.name, d.district_number, d.description,
    (select p.name from profiles p where p.role = 'district_pastor' and p.district_id = d.id and p.is_active limit 1)
  from districts d order by d.district_number
$$;

create function public.public_area_supervisors() returns table (
  id uuid, name text, district_id uuid, district_name text, district_number int, assigned_name text
) language sql stable security definer set search_path = public as $$
  select a.id, a.name, a.district_id, d.name, d.district_number,
    (select p.name from profiles p where p.role = 'area_supervisor' and p.area_supervisor_id = a.id and p.is_active limit 1)
  from area_supervisors a join districts d on d.id = a.district_id order by a.name
$$;

create function public.public_zonal_supervisors() returns table (
  id uuid, name text, district_id uuid, district_name text, district_number int, area_supervisor_ids uuid[], assigned_name text
) language sql stable security definer set search_path = public as $$
  select z.id, z.name, z.district_id, d.name, d.district_number, z.area_supervisor_ids,
    (select p.name from profiles p where p.role = 'zonal_supervisor' and p.zonal_supervisor_id = z.id and p.is_active limit 1)
  from zonal_supervisors z join districts d on d.id = z.district_id order by z.name
$$;

create function public.public_cith_centres() returns table (
  id uuid, name text, location text, area_supervisor_id uuid, area_name text, district_id uuid, leader_names text[]
) language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.location, c.area_supervisor_id, a.name, a.district_id,
    coalesce((select array_agg(p.name order by p.created_at) from profiles p
      where p.role = 'cith_centre' and p.cith_centre_id = c.id and p.is_active), '{}')
  from cith_centres c join area_supervisors a on a.id = c.area_supervisor_id order by c.name
$$;

grant execute on function
  public.public_districts(), public.public_area_supervisors(),
  public.public_zonal_supervisors(), public.public_cith_centres()
  to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.districts enable row level security;
alter table public.area_supervisors enable row level security;
alter table public.zonal_supervisors enable row level security;
alter table public.cith_centres enable row level security;
alter table public.profiles enable row level security;
alter table public.weekly_reports enable row level security;
alter table public.notifications enable row level security;
alter table public.messages enable row level security;
alter table public.position_change_requests enable row level security;

-- Organisation structure: readable by any signed-in user.
create policy districts_read on public.districts for select to authenticated using (true);
create policy districts_admin on public.districts for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy areas_read on public.area_supervisors for select to authenticated using (true);
create policy areas_write on public.area_supervisors for all to authenticated
  using (public.is_admin() or (public.current_user_role() = 'district_pastor'
    and district_id = (select district_id from public.profiles where id = auth.uid())))
  with check (public.is_admin() or (public.current_user_role() = 'district_pastor'
    and district_id = (select district_id from public.profiles where id = auth.uid())));

create policy zonals_read on public.zonal_supervisors for select to authenticated using (true);
create policy zonals_write on public.zonal_supervisors for all to authenticated
  using (public.is_admin() or (public.current_user_role() = 'district_pastor'
    and district_id = (select district_id from public.profiles where id = auth.uid())))
  with check (public.is_admin() or (public.current_user_role() = 'district_pastor'
    and district_id = (select district_id from public.profiles where id = auth.uid())));
create policy zonals_update_own on public.zonal_supervisors for update to authenticated
  using (public.current_user_role() = 'zonal_supervisor'
    and id = (select zonal_supervisor_id from public.profiles where id = auth.uid()))
  with check (public.current_user_role() = 'zonal_supervisor'
    and id = (select zonal_supervisor_id from public.profiles where id = auth.uid()));

create policy centres_read on public.cith_centres for select to authenticated using (true);
create policy centres_write on public.cith_centres for all to authenticated
  using (public.is_admin()
    or (public.current_user_role() = 'area_supervisor'
        and area_supervisor_id = (select area_supervisor_id from public.profiles where id = auth.uid()))
    or (public.current_user_role() = 'district_pastor'
        and area_supervisor_id in (select a.id from public.area_supervisors a
             where a.district_id = (select district_id from public.profiles where id = auth.uid()))))
  with check (public.is_admin()
    or (public.current_user_role() = 'area_supervisor'
        and area_supervisor_id = (select area_supervisor_id from public.profiles where id = auth.uid()))
    or (public.current_user_role() = 'district_pastor'
        and area_supervisor_id in (select a.id from public.area_supervisors a
             where a.district_id = (select district_id from public.profiles where id = auth.uid()))));

-- Profiles double as the people directory (messaging, report authors).
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_admin_update on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Reports
create policy reports_read on public.weekly_reports for select to authenticated
  using (public.can_access_centre(cith_centre_id));
create policy reports_submit on public.weekly_reports for insert to authenticated
  with check (public.current_user_role() = 'cith_centre');
create policy reports_delete on public.weekly_reports for delete to authenticated
  using (public.is_admin() or (submitted_by = auth.uid() and status in ('pending', 'rejected')));

-- Notifications: read and mark your own. Rows are created by triggers only.
create policy notifications_read on public.notifications for select to authenticated using (recipient = auth.uid());
create policy notifications_mark on public.notifications for update to authenticated
  using (recipient = auth.uid()) with check (recipient = auth.uid());

-- Messages
create policy messages_read on public.messages for select to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());
create policy messages_send on public.messages for insert to authenticated with check (from_user = auth.uid());
create policy messages_delete on public.messages for delete to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());

-- Position change requests
create policy requests_read on public.position_change_requests for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy requests_create on public.position_change_requests for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');
create policy requests_cancel on public.position_change_requests for delete to authenticated
  using (user_id = auth.uid() and status = 'pending');
