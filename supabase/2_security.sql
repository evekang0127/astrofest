-- 보안 강화: 명단 조회 차단, 등록 개수 제한, 변경 기록
begin;

-- 1. 아무나 "이 이메일이 선생님인가?"를 물어볼 수 없게 한다. 본인 이메일이거나 선생님일 때만 답한다.
create or replace function public.sp_email_ok(e text) returns boolean language sql stable security definer set search_path = '' as $$
  select (lower(e) = public.sp_email() or public.sp_is_teacher())
    and (exists (select 1 from public.sp_domains d where d.domain = split_part(lower(e), '@', 2))
      or exists (select 1 from public.sp_staff s where s.email = lower(e)))
$$;

-- 2. 한 계정이 뚫려도 DB를 가득 채우지 못하게 개수를 제한한다.
create function public.sp_limit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'sp_subjects' then
    if (select count(*) from public.sp_subjects where teacher_email = new.teacher_email) >= 30 then
      raise exception '과목은 30개까지 추가할 수 있습니다.'; end if;
  elsif tg_table_name = 'sp_helpers' then
    if (select count(*) from public.sp_helpers where subject_id = new.subject_id) >= 10 then
      raise exception '일정 도우미는 과목마다 10명까지 지정할 수 있습니다.'; end if;
  else
    if (select count(*) from public.sp_assessments where subject_id = new.subject_id) >= 300 then
      raise exception '일정은 과목마다 300개까지 등록할 수 있습니다. 지난 일정을 삭제하세요.'; end if;
  end if;
  return new;
end $$;
create trigger sp_z_limit before insert on public.sp_subjects for each row execute function public.sp_limit();
create trigger sp_z_limit before insert on public.sp_helpers for each row execute function public.sp_limit();
create trigger sp_z_limit before insert on public.sp_assessments for each row execute function public.sp_limit();

-- 3. 누가 언제 무엇을 바꿨는지 남긴다. 사이트에서는 아무도 읽거나 지울 수 없고 180일 뒤 지워진다.
create table public.sp_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text, action text not null, item text not null,
  before jsonb, after jsonb
);
create index sp_log_at on public.sp_log(at);
alter table public.sp_log enable row level security;
revoke all on public.sp_log from public, anon, authenticated;
create function public.sp_write_log() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.sp_log(actor, action, item, before, after) values (public.sp_email(), tg_op, tg_table_name,
    case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  delete from public.sp_log where at < now() - interval '180 days';
  return null;
end $$;
create trigger sp_log after insert or update or delete on public.sp_subjects for each row execute function public.sp_write_log();
create trigger sp_log after insert or update or delete on public.sp_helpers for each row execute function public.sp_write_log();
create trigger sp_log after insert or update or delete on public.sp_assessments for each row execute function public.sp_write_log();
create trigger sp_log after insert or update or delete on public.sp_staff for each row execute function public.sp_write_log();

revoke execute on function public.sp_limit(), public.sp_write_log() from public, anon, authenticated;
commit;
