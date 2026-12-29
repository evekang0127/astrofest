-- 수행평가 알리미 DB. 기존 ASTROFEST 표는 건드리지 않고 sp_ 로 시작하는 표만 만든다.
-- 권한은 전부 여기(RLS)에서 막는다. 화면의 버튼 숨김은 편의일 뿐이다.
begin;

create table public.sp_domains (            -- 로그인을 허용할 학교 계정 주소
  domain text primary key check (domain = lower(domain) and domain not like '%@%')
);
create table public.sp_staff (              -- 선생님과 관리자 명단
  email text primary key check (email = lower(email) and email like '_%@_%'),
  name text not null check (char_length(trim(name)) between 1 and 20),
  is_teacher boolean not null default true,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.sp_subjects (           -- 선생님이 만드는 과목
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 30),
  grade smallint not null check (grade between 1 and 3),
  teacher_email text not null references public.sp_staff(email) on delete restrict,
  teacher_name text not null default '',
  created_at timestamptz not null default now(),
  unique (teacher_email, name, grade)
);
create table public.sp_helpers (            -- 과목별 일정 도우미
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.sp_subjects(id) on delete cascade,
  email text not null check (email = lower(email) and email like '_%@_%'),
  created_at timestamptz not null default now(),
  unique (subject_id, email)
);
create table public.sp_assessments (        -- 수행평가 일정
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.sp_subjects(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 60),
  detail text not null default '' check (char_length(detail) <= 1000),
  class_no smallint check (class_no between 1 and 20),   -- 비어 있으면 학년 전체
  due_at timestamptz not null,
  posted_role text not null default 'teacher',
  created_by text,
  updated_at timestamptz not null default now()
);
create index sp_assessments_due on public.sp_assessments(due_at);
create index sp_assessments_subject on public.sp_assessments(subject_id);

-- ===== 누구인지 확인 =====
-- 구글로 로그인한 사람의 이메일만 인정한다.
create function public.sp_email() returns text language sql stable set search_path = '' as $$
  select case when coalesce(auth.jwt() -> 'app_metadata' -> 'providers', '[]'::jsonb) ? 'google'
    then lower(auth.jwt() ->> 'email') end
$$;
create function public.sp_email_ok(e text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sp_domains d where d.domain = split_part(lower(e), '@', 2))
      or exists (select 1 from public.sp_staff s where s.email = lower(e))
$$;
create function public.sp_is_member() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.sp_email_ok(public.sp_email()), false)
$$;
create function public.sp_is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sp_staff where email = public.sp_email() and is_admin)
$$;
create function public.sp_is_teacher() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sp_staff where email = public.sp_email() and is_teacher)
$$;
create function public.sp_owns(sid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.sp_is_teacher() and exists (select 1 from public.sp_subjects where id = sid and teacher_email = public.sp_email())
$$;
create function public.sp_can_edit(sid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.sp_owns(sid) or (public.sp_is_member()
    and exists (select 1 from public.sp_helpers where subject_id = sid and email = public.sp_email()))
$$;
create function public.sp_me() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'email', public.sp_email(), 'allowed', public.sp_is_member(),
    'admin', public.sp_is_admin(), 'teacher', public.sp_is_teacher(),
    'own', coalesce((select jsonb_agg(id) from public.sp_subjects s where public.sp_owns(s.id)), '[]'::jsonb),
    'helper', coalesce((select jsonb_agg(subject_id) from public.sp_helpers where email = public.sp_email() and public.sp_is_member()), '[]'::jsonb))
$$;

-- ===== 작성자 정보는 서버가 채운다 (브라우저가 속일 수 없음) =====
create function public.sp_subject_fill() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then new.teacher_email := old.teacher_email;
  else new.teacher_email := coalesce(public.sp_email(), new.teacher_email); end if;
  new.teacher_name := (select name from public.sp_staff where email = new.teacher_email);
  return new;
end $$;
create trigger sp_subject_fill before insert or update on public.sp_subjects for each row execute function public.sp_subject_fill();

create function public.sp_assessment_fill() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then new.created_by := old.created_by; new.posted_role := old.posted_role;
  else
    new.created_by := public.sp_email();
    new.posted_role := case when public.sp_owns(new.subject_id) then 'teacher' else 'helper' end;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger sp_assessment_fill before insert or update on public.sp_assessments for each row execute function public.sp_assessment_fill();

-- ===== 접근 규칙 =====
alter table public.sp_domains enable row level security;
alter table public.sp_staff enable row level security;
alter table public.sp_subjects enable row level security;
alter table public.sp_helpers enable row level security;
alter table public.sp_assessments enable row level security;
revoke all on public.sp_domains, public.sp_staff, public.sp_subjects, public.sp_helpers, public.sp_assessments from public, anon, authenticated;

-- 이메일(teacher_email, created_by)은 학생에게 보이지 않도록 열 단위로만 허용한다.
grant select (email, name, is_teacher, is_admin), insert (email, name), delete on public.sp_staff to authenticated;
grant select (id, name, grade, teacher_name), insert (name, grade), update (name, grade), delete on public.sp_subjects to authenticated;
grant select (id, subject_id, email), insert (subject_id, email), delete on public.sp_helpers to authenticated;
grant select (id, subject_id, title, detail, class_no, due_at, posted_role, updated_at),
      insert (subject_id, title, detail, class_no, due_at),
      update (subject_id, title, detail, class_no, due_at), delete on public.sp_assessments to authenticated;

create policy staff_read on public.sp_staff for select to authenticated using (public.sp_is_admin());
create policy staff_add  on public.sp_staff for insert to authenticated with check (public.sp_is_admin() and not is_admin);
create policy staff_del  on public.sp_staff for delete to authenticated using (public.sp_is_admin() and not is_admin);

create policy subj_read on public.sp_subjects for select to authenticated using (public.sp_is_member());
create policy subj_add  on public.sp_subjects for insert to authenticated with check (public.sp_is_teacher() and teacher_email = public.sp_email());
create policy subj_upd  on public.sp_subjects for update to authenticated using (public.sp_owns(id)) with check (public.sp_owns(id));
create policy subj_del  on public.sp_subjects for delete to authenticated using (public.sp_owns(id));

create policy help_read on public.sp_helpers for select to authenticated using (public.sp_owns(subject_id));
create policy help_add  on public.sp_helpers for insert to authenticated with check (public.sp_owns(subject_id) and public.sp_email_ok(email));
create policy help_del  on public.sp_helpers for delete to authenticated using (public.sp_owns(subject_id));

create policy asm_read on public.sp_assessments for select to authenticated using (public.sp_is_member());
create policy asm_add  on public.sp_assessments for insert to authenticated with check (public.sp_can_edit(subject_id));
create policy asm_upd  on public.sp_assessments for update to authenticated using (public.sp_can_edit(subject_id)) with check (public.sp_can_edit(subject_id));
create policy asm_del  on public.sp_assessments for delete to authenticated using (public.sp_owns(subject_id));  -- 삭제는 선생님만

revoke execute on function public.sp_email(), public.sp_email_ok(text), public.sp_is_member(), public.sp_is_admin(), public.sp_is_teacher(),
  public.sp_owns(uuid), public.sp_can_edit(uuid), public.sp_me(), public.sp_subject_fill(), public.sp_assessment_fill() from public, anon, authenticated;
grant execute on function public.sp_email(), public.sp_email_ok(text), public.sp_is_member(), public.sp_is_admin(), public.sp_is_teacher(),
  public.sp_owns(uuid), public.sp_can_edit(uuid), public.sp_me() to authenticated;
commit;
