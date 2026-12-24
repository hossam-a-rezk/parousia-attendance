-- Basma attendance: tables, access rules and attendance logic.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------- tables
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(full_name) between 1 and 120),
  email text not null,
  role text not null default 'lecturer' check (role in ('admin','lecturer')),
  status text not null default 'pending' check (status in ('pending','active','blocked')),
  created_at timestamptz not null default now()
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  lecturer_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  code text check (length(code) <= 40),
  created_at timestamptz not null default now()
);
create index on public.courses(lecturer_id);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  full_name text not null check (length(full_name) between 1 and 120),
  lcd_name text check (lcd_name ~ '^[ -~]{1,16}$'),
  code text not null check (length(code) between 1 and 40),
  group_name text check (length(group_name) between 1 and 60),
  phone text check (length(phone) <= 30),
  created_at timestamptz not null default now(),
  unique (owner_id, code)
);

create table public.enrollments (
  course_id uuid not null references public.courses(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (course_id, student_id)
);
create index on public.enrollments(student_id);

create table public.lectures (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  room text check (length(room) <= 60),
  group_name text check (length(group_name) between 1 and 60),
  weekdays smallint[] not null check (cardinality(weekdays) between 1 and 7 and weekdays <@ array[0,1,2,3,4,5,6]::smallint[]),
  start_time time not null,
  end_time time not null,
  from_date date not null default current_date,
  until_date date,
  open_before_min int not null default 15 check (open_before_min between 0 and 180),
  late_after_min int not null default 10 check (late_after_min between 0 and 600),
  absent_after_min int not null default 30 check (absent_after_min between 0 and 600),
  updated_at timestamptz not null default now(),
  check (end_time > start_time),
  check (absent_after_min >= late_after_min),
  check (until_date is null or until_date >= from_date)
);
create index on public.lectures(course_id);

-- One dated occurrence of a lecture. Rules are copied here, so editing a
-- schedule later never rewrites past attendance.
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  lecture_id uuid references public.lectures(id) on delete set null,
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null,
  group_name text,
  session_date date not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  opens_at timestamptz not null,
  late_at timestamptz not null,
  absent_at timestamptz not null,
  finalized boolean not null default false,
  unique (lecture_id, session_date)
);
create index on public.sessions(course_id, session_date);
create index on public.sessions(ends_at) where not finalized;

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  shared boolean not null default false,
  token_hash bytea not null unique,
  last_seen_at timestamptz,
  sensor_ok boolean,
  used_slots int[] not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.devices(owner_id);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  status text not null check (status in ('present','late','absent')),
  scanned_at timestamptz,
  delay_min int not null default 0,
  source text not null check (source in ('device','manual','auto')),
  device_id uuid references public.devices(id) on delete set null,
  unique (session_id, student_id)
);
create index on public.attendance(student_id);
create index on public.attendance(device_id);

create table public.fingerprints (
  device_id uuid not null references public.devices(id) on delete cascade,
  finger_id int not null check (finger_id between 0 and 999),
  student_id uuid not null references public.students(id) on delete cascade,
  primary key (device_id, finger_id),
  unique (device_id, student_id)
);
create index on public.fingerprints(student_id);

create table public.device_commands (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.devices(id) on delete cascade,
  kind text not null check (kind in ('enroll','delete')),
  finger_id int not null,
  student_id uuid references public.students(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','sent','done','failed')),
  message text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index on public.device_commands(device_id, status);
create index on public.device_commands(student_id);

create table public.scan_events (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.devices(id) on delete cascade,
  finger_id int,
  student_id uuid references public.students(id) on delete set null,
  result text not null,
  line1 text not null,
  line2 text not null,
  created_at timestamptz not null default now()
);
create index on public.scan_events(device_id, id desc);
create index on public.scan_events(student_id);

create table public.grades (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  title text not null check (length(title) between 1 and 80),
  score numeric(7,2) not null check (score >= 0),
  max_score numeric(7,2) not null check (max_score > 0),
  updated_at timestamptz not null default now(),
  check (score <= max_score),
  unique (course_id, student_id, title)
);
create index on public.grades(student_id);

create table private.setup (
  only_row boolean primary key default true check (only_row),
  code_hash bytea not null,
  used_at timestamptz
);

-- --------------------------------------------------------- access helpers
create function private.is_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and status = 'active') $$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and status = 'active' and role = 'admin') $$;

create function private.has_course(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin() or (private.is_active()
    and exists (select 1 from public.courses where id = cid and lecturer_id = auth.uid())) $$;

create function private.has_student(sid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin() or (private.is_active() and (
    exists (select 1 from public.students where id = sid and owner_id = auth.uid())
    or exists (select 1 from public.enrollments e join public.courses c on c.id = e.course_id
               where e.student_id = sid and c.lecturer_id = auth.uid()))) $$;

create function private.has_device(did uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin() or (private.is_active()
    and exists (select 1 from public.devices where id = did and (owner_id = auth.uid() or shared))) $$;

create function private.in_course(sid uuid, cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.enrollments where student_id = sid and course_id = cid) $$;

-- ------------------------------------------------------------------- RLS
do $$ declare t text; begin
  foreach t in array array['profiles','courses','students','enrollments','lectures','sessions','devices',
    'attendance','fingerprints','device_commands','scan_events','grades'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
alter table private.setup enable row level security;

grant select on public.profiles, public.sessions, public.attendance, public.device_commands, public.scan_events to authenticated;
grant update (full_name, role, status) on public.profiles to authenticated;
grant select, insert, update, delete on public.courses, public.students, public.lectures, public.grades to authenticated;
grant select, insert, delete on public.enrollments, public.fingerprints to authenticated;
-- token_hash is deliberately not readable
grant select (id, owner_id, name, shared, last_seen_at, sensor_ok, used_slots, created_at) on public.devices to authenticated;
grant update (name, shared), delete on public.devices to authenticated;

create policy read on public.profiles for select to authenticated using (id = (select auth.uid()) or (select private.is_admin()));
create policy edit on public.profiles for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy own on public.courses for all to authenticated
  using ((select private.is_admin()) or ((select private.is_active()) and lecturer_id = (select auth.uid())))
  with check ((select private.is_admin()) or ((select private.is_active()) and lecturer_id = (select auth.uid())));

create policy read on public.students for select to authenticated
  using ((select private.is_admin()) or ((select private.is_active()) and owner_id = (select auth.uid())) or private.has_student(id));
create policy add on public.students for insert to authenticated
  with check ((select private.is_admin()) or ((select private.is_active()) and owner_id = (select auth.uid())));
create policy edit on public.students for update to authenticated
  using ((select private.is_admin()) or ((select private.is_active()) and owner_id = (select auth.uid())))
  with check ((select private.is_admin()) or ((select private.is_active()) and owner_id = (select auth.uid())));
create policy remove on public.students for delete to authenticated
  using ((select private.is_admin()) or ((select private.is_active()) and owner_id = (select auth.uid())));

create policy read on public.enrollments for select to authenticated using (private.has_course(course_id));
create policy add on public.enrollments for insert to authenticated with check (private.has_course(course_id) and private.has_student(student_id));
create policy remove on public.enrollments for delete to authenticated using (private.has_course(course_id));

create policy own on public.lectures for all to authenticated using (private.has_course(course_id)) with check (private.has_course(course_id));
create policy read on public.sessions for select to authenticated using (private.has_course(course_id));
create policy read on public.attendance for select to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id and private.has_course(s.course_id)));
create policy own on public.grades for all to authenticated
  using (private.has_course(course_id))
  with check (private.has_course(course_id) and private.in_course(student_id, course_id));

create policy read on public.devices for select to authenticated using (private.has_device(id));
create policy edit on public.devices for update to authenticated
  using ((select private.is_admin()) or ((select private.is_active()) and owner_id = (select auth.uid())))
  with check ((select private.is_admin()) or ((select private.is_active()) and owner_id = (select auth.uid())));
create policy remove on public.devices for delete to authenticated
  using ((select private.is_admin()) or ((select private.is_active()) and owner_id = (select auth.uid())));

create policy read on public.fingerprints for select to authenticated using (private.has_device(device_id) and private.has_student(student_id));
create policy add on public.fingerprints for insert to authenticated with check (private.has_device(device_id) and private.has_student(student_id));
create policy remove on public.fingerprints for delete to authenticated using (private.has_device(device_id) and private.has_student(student_id));
create policy read on public.device_commands for select to authenticated
  using (private.has_device(device_id) and student_id is not null and private.has_student(student_id));
-- Shared devices: other lecturers see only scans of their own students.
create policy read on public.scan_events for select to authenticated using (
  (student_id is not null and private.has_student(student_id))
  or (student_id is null and exists (select 1 from public.devices d where d.id = device_id
      and (d.owner_id = (select auth.uid()) or (select private.is_admin())) and (select private.is_active()))));

-- -------------------------------------------------------------- triggers
create function private.new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Role and status are never taken from user-supplied metadata.
  insert into public.profiles (id, full_name, email)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1)), 120), new.email);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.new_user();

create function private.keep_one_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'admin' and old.status = 'active' and not (new.role = 'admin' and new.status = 'active') then
    perform pg_advisory_xact_lock(77002);
    if not exists (select 1 from public.profiles where role = 'admin' and status = 'active' and id <> old.id) then
      raise exception 'LAST_ADMIN';
    end if;
  end if;
  return new;
end $$;
create trigger keep_one_admin before update on public.profiles for each row execute function private.keep_one_admin();

-- Removing a link also erases the template from the sensor.
create function private.fingerprint_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.devices where id = old.device_id) then
    insert into public.device_commands (device_id, kind, finger_id) values (old.device_id, 'delete', old.finger_id);
  end if;
  return old;
end $$;
create trigger fingerprint_removed after delete on public.fingerprints for each row execute function private.fingerprint_removed();

-- ------------------------------------------------------- session building
create function private.sync_sessions() returns void
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Africa/Cairo')::date;
begin
  perform pg_advisory_xact_lock(77001);

  -- drop untouched open sessions that the current schedule no longer contains
  delete from public.sessions s using public.lectures l
  where l.id = s.lecture_id and not s.finalized
    and (not (extract(dow from s.session_date)::smallint = any(l.weekdays))
         or s.session_date < l.from_date or s.session_date > coalesce(l.until_date, s.session_date))
    and not exists (select 1 from public.attendance a where a.session_id = s.id);

  insert into public.sessions (lecture_id, course_id, title, group_name, session_date, starts_at, ends_at, opens_at, late_at, absent_at)
  select l.id, l.course_id, l.title, l.group_name, d::date, t.s, t.e,
         t.s - make_interval(mins => l.open_before_min),
         t.s + make_interval(mins => l.late_after_min),
         t.s + make_interval(mins => l.absent_after_min)
  from public.lectures l
  cross join lateral generate_series(greatest(l.from_date, today - 7)::timestamp, least(coalesce(l.until_date, today), today)::timestamp, interval '1 day') d
  cross join lateral (select (d::date + l.start_time) at time zone 'Africa/Cairo' as s,
                             (d::date + l.end_time) at time zone 'Africa/Cairo' as e) t
  where extract(dow from d)::smallint = any(l.weekdays) and t.e > l.updated_at
  on conflict (lecture_id, session_date) do update
    set course_id = excluded.course_id, title = excluded.title, group_name = excluded.group_name,
        starts_at = excluded.starts_at, ends_at = excluded.ends_at, opens_at = excluded.opens_at,
        late_at = excluded.late_at, absent_at = excluded.absent_at
    where not public.sessions.finalized
      and (public.sessions.title, public.sessions.group_name, public.sessions.starts_at, public.sessions.ends_at, public.sessions.opens_at, public.sessions.late_at, public.sessions.absent_at)
        is distinct from (excluded.title, excluded.group_name, excluded.starts_at, excluded.ends_at, excluded.opens_at, excluded.late_at, excluded.absent_at);

  -- close ended sessions: everyone enrolled who never scanned is absent
  insert into public.attendance (session_id, student_id, status, source)
  select s.id, e.student_id, 'absent', 'auto'
  from public.sessions s
  join public.enrollments e on e.course_id = s.course_id and e.created_at < s.ends_at
  join public.students st on st.id = e.student_id and (s.group_name is null or s.group_name = st.group_name)
  where not s.finalized and s.ends_at < now()
  on conflict do nothing;
  update public.sessions set finalized = true where not finalized and ends_at < now();

  update public.device_commands set status = 'failed', message = 'EXPIRED'
  where kind = 'enroll' and status in ('pending','sent') and created_at < now() - interval '4 minutes';
  delete from public.scan_events where created_at < now() - interval '90 days';
end $$;

create function private.lecture_touch() returns trigger
language plpgsql set search_path = '' as $$ begin new.updated_at := now(); return new; end $$;
create trigger lecture_touch before insert or update on public.lectures for each row execute function private.lecture_touch();

create function private.lecture_changed() returns trigger
language plpgsql security definer set search_path = '' as $$ begin perform private.sync_sessions(); return null; end $$;
create trigger lecture_changed after insert or update on public.lectures for each statement execute function private.lecture_changed();

create function private.lecture_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.sessions s where s.lecture_id = old.id and not s.finalized
    and not exists (select 1 from public.attendance a where a.session_id = s.id);
  return old;
end $$;
create trigger lecture_removed before delete on public.lectures for each row execute function private.lecture_removed();

create function private.classify(p_at timestamptz, p_late timestamptz, p_absent timestamptz) returns text
language sql immutable set search_path = '' as $$
  select case when p_at <= p_late then 'present' when p_at <= p_absent then 'late' else 'absent' end $$;

-- ------------------------------------------------------------ device API
create function private.device_from_token(p_token text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.devices where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8')) $$;

create function public.device_scan(p_token text, p_finger_id int, p_age_s int default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  did uuid := private.device_from_token(p_token);
  at_time timestamptz := now() - make_interval(secs => greatest(0, least(coalesce(p_age_s, 0), 86400)));
  st public.students; se public.sessions; prev public.attendance;
  res text; l1 text; l2 text; who text; stat text;
begin
  if did is null then return jsonb_build_object('ok', false, 'error', 'BAD_TOKEN', 'line1', 'DEVICE NOT', 'line2', 'AUTHORIZED'); end if;
  perform private.sync_sessions();
  update public.devices set last_seen_at = now(), sensor_ok = true where id = did;

  select s.* into st from public.fingerprints f join public.students s on s.id = f.student_id
  where f.device_id = did and f.finger_id = p_finger_id;

  if st.id is null then
    res := 'unknown'; l1 := 'UNKNOWN USER'; l2 := 'NOT REGISTERED';
  else
    who := coalesce(st.lcd_name, case when st.full_name ~ '^[ -~]+$' then left(st.full_name, 16) end,
                    case when st.code ~ '^[ -~]+$' then left('ID ' || st.code, 16) end, 'ID ' || p_finger_id);
    -- a repeated touch must not fall through to the neighbouring lecture
    select a.* into prev from public.attendance a
    where a.student_id = st.id and a.source = 'device' and a.scanned_at between at_time - interval '3 minutes' and at_time + interval '3 minutes' limit 1;
    if prev.id is null then
      select s.* into se from public.sessions s
      join public.enrollments e on e.course_id = s.course_id and e.student_id = st.id
      where at_time between s.opens_at and s.ends_at and (s.group_name is null or s.group_name = st.group_name)
      order by exists (select 1 from public.attendance a where a.session_id = s.id and a.student_id = st.id and a.source <> 'auto'),
               abs(extract(epoch from at_time - s.starts_at)) limit 1;
      if se.id is not null then
        select a.* into prev from public.attendance a where a.session_id = se.id and a.student_id = st.id and a.source <> 'auto';
      end if;
    end if;

    if prev.id is not null then
      res := 'duplicate'; l1 := 'ALREADY RECORDED'; l2 := who;
    elsif se.id is null then
      res := 'no_lecture'; l1 := 'NO LECTURE NOW'; l2 := who;
    else
      stat := private.classify(at_time, se.late_at, se.absent_at);
      insert into public.attendance (session_id, student_id, status, scanned_at, delay_min, source, device_id)
      values (se.id, st.id, stat, at_time, greatest(0, floor(extract(epoch from at_time - se.starts_at) / 60))::int, 'device', did)
      on conflict (session_id, student_id) do update
        set status = excluded.status, scanned_at = excluded.scanned_at, delay_min = excluded.delay_min, source = 'device', device_id = excluded.device_id
        where public.attendance.source = 'auto';
      res := stat;
      l1 := case stat when 'present' then 'PRESENT' when 'late' then 'LATE' else 'TOO LATE: ABSENT' end; l2 := who;
    end if;
  end if;

  insert into public.scan_events (device_id, finger_id, student_id, result, line1, line2, created_at)
  values (did, p_finger_id, st.id, res, l1, l2, at_time);
  return jsonb_build_object('ok', res in ('present','late','absent','duplicate'), 'result', res, 'line1', l1, 'line2', l2);
end $$;

create function public.device_poll(p_token text, p_slots int[] default null, p_sensor_ok boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare did uuid := private.device_from_token(p_token); c public.device_commands;
begin
  if did is null then return jsonb_build_object('ok', false, 'error', 'BAD_TOKEN'); end if;
  update public.devices set last_seen_at = now(), sensor_ok = coalesce(p_sensor_ok, true),
    used_slots = coalesce(p_slots[1:1000], used_slots) where id = did;
  select * into c from public.device_commands
  where device_id = did and (status = 'pending' or (status = 'sent' and kind = 'delete' and sent_at < now() - interval '2 minutes'))
    and (kind = 'delete' or created_at > now() - interval '4 minutes')
  order by id limit 1 for update skip locked;
  if c.id is null then return jsonb_build_object('ok', true); end if;
  update public.device_commands set status = 'sent', sent_at = now() where id = c.id;
  return jsonb_build_object('ok', true, 'command', jsonb_build_object('id', c.id, 'kind', c.kind, 'finger_id', c.finger_id));
end $$;

create function public.device_result(p_token text, p_command_id bigint, p_ok boolean, p_message text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare did uuid := private.device_from_token(p_token); c public.device_commands;
begin
  if did is null then return jsonb_build_object('ok', false, 'error', 'BAD_TOKEN'); end if;
  select * into c from public.device_commands where id = p_command_id and device_id = did and status = 'sent' for update;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'NO_COMMAND'); end if;
  update public.device_commands set status = case when p_ok then 'done' else 'failed' end, message = left(p_message, 60) where id = c.id;
  if p_ok and c.kind = 'enroll' then
    insert into public.fingerprints (device_id, finger_id, student_id) values (did, c.finger_id, c.student_id) on conflict do nothing;
    update public.devices set used_slots = array(select distinct x from unnest(used_slots || c.finger_id) x order by x) where id = did;
  elsif p_ok then
    update public.devices set used_slots = array_remove(used_slots, c.finger_id) where id = did;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- --------------------------------------------------------------- app API
create function public.create_device(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(20), 'hex'); did uuid;
begin
  if not private.is_active() then raise exception 'FORBIDDEN'; end if;
  insert into public.devices (owner_id, name, token_hash) values (auth.uid(), trim(p_name), sha256(convert_to(t, 'UTF8'))) returning id into did;
  return jsonb_build_object('id', did, 'token', t);
end $$;

create function public.rotate_device_token(p_device uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(20), 'hex');
begin
  update public.devices set token_hash = sha256(convert_to(t, 'UTF8')), last_seen_at = null
  where id = p_device and (private.is_admin() or (private.is_active() and owner_id = auth.uid()));
  if not found then raise exception 'FORBIDDEN'; end if;
  return t;
end $$;

create function public.request_enroll(p_student uuid, p_device uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare slot int; cid bigint;
begin
  if not (private.has_student(p_student) and private.has_device(p_device)) then raise exception 'FORBIDDEN'; end if;
  perform 1 from public.devices where id = p_device for update;
  update public.device_commands set status = 'failed', message = 'REPLACED'
  where device_id = p_device and kind = 'enroll' and status = 'pending' and student_id = p_student;
  select finger_id into slot from public.fingerprints where device_id = p_device and student_id = p_student;
  if slot is null then
    -- never overwrite a template that is already on the sensor
    select n into slot from generate_series(1, 126) n
    where not exists (select 1 from public.fingerprints where device_id = p_device and finger_id = n)
      and not exists (select 1 from public.devices d where d.id = p_device and n = any(d.used_slots))
      and not exists (select 1 from public.device_commands where device_id = p_device and finger_id = n and status in ('pending','sent') and created_at > now() - interval '5 minutes')
    order by n limit 1;
  end if;
  if slot is null then raise exception 'SENSOR_FULL'; end if;
  insert into public.device_commands (device_id, kind, finger_id, student_id) values (p_device, 'enroll', slot, p_student) returning id into cid;
  return cid;
end $$;

create function public.set_attendance(p_session uuid, p_student uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare se public.sessions;
begin
  select * into se from public.sessions where id = p_session;
  if se.id is null or not private.has_course(se.course_id) or not private.in_course(p_student, se.course_id) then raise exception 'FORBIDDEN'; end if;
  insert into public.attendance (session_id, student_id, status, source, scanned_at, delay_min)
  values (p_session, p_student, p_status, 'manual', null, 0)
  on conflict (session_id, student_id) do update set status = excluded.status, source = 'manual',
    delay_min = case when excluded.status = 'late' then public.attendance.delay_min else 0 end;
end $$;

-- Setup and account services are called only by the accounts edge function.
create function public.claim_setup(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update private.setup set used_at = now() where used_at is null and code_hash = sha256(convert_to(p_code, 'UTF8'));
  return found;
end $$;
create function public.finish_setup(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set role = 'admin', status = 'active' where id = p_user $$;
create function public.release_setup() returns void
language sql security definer set search_path = '' as $$
  update private.setup set used_at = null where not exists (select 1 from public.profiles where role = 'admin') $$;

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_active(), private.is_admin(), private.has_course(uuid), private.has_student(uuid),
  private.has_device(uuid), private.in_course(uuid, uuid) to authenticated;
grant execute on function public.create_device(text), public.rotate_device_token(uuid), public.request_enroll(uuid, uuid),
  public.set_attendance(uuid, uuid, text) to authenticated;
-- The fingerprint reader has no user session; its secret token is the credential.
grant execute on function public.device_scan(text, int, int), public.device_poll(text, int[], boolean),
  public.device_result(text, bigint, boolean, text) to anon;
grant execute on function public.claim_setup(text), public.finish_setup(uuid), public.release_setup() to service_role;
grant select, update on public.profiles to service_role;

-- closes finished lectures even when nobody has the site open
create extension if not exists pg_cron;
select cron.schedule('basma-sync-sessions', '*/5 * * * *', 'select private.sync_sessions()');
