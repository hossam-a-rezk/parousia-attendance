-- Attendance marks for a period: the lecturer sets how many sessions count and what they are worth.
create table public.attendance_plans (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  from_date date not null,
  to_date date not null,
  sessions smallint not null check (sessions between 1 and 300),
  marks numeric(7,2) not null check (marks > 0),
  created_at timestamptz not null default now(),
  check (to_date >= from_date),
  unique (course_id, from_date, to_date)
);
-- Only students the lecturer adjusted by hand have a row. Everyone else follows the recorded attendance.
create table public.attendance_adjustments (
  plan_id uuid not null references public.attendance_plans(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  attended smallint not null check (attended between 0 and 300),
  updated_at timestamptz not null default now(),
  primary key (plan_id, student_id)
);
create index on public.attendance_adjustments(student_id);

alter table public.attendance_plans enable row level security;
alter table public.attendance_adjustments enable row level security;
revoke all on public.attendance_plans, public.attendance_adjustments from anon, authenticated;
grant select, insert, update, delete on public.attendance_plans, public.attendance_adjustments to authenticated;

create policy own on public.attendance_plans for all to authenticated
  using (private.has_course(course_id)) with check (private.has_course(course_id));
create policy own on public.attendance_adjustments for all to authenticated
  using (exists (select 1 from public.attendance_plans p where p.id = plan_id and private.has_course(p.course_id)))
  with check (exists (select 1 from public.attendance_plans p where p.id = plan_id and private.has_course(p.course_id) and private.in_course(student_id, p.course_id)));
