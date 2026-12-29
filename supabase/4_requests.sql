-- 민원: 학교 계정이면 누구나 쓰고 읽는다. 작성자는 누구에게도 보이지 않고, 진행 상황 변경과 삭제는 선생님·관리자만 한다.
begin;
create table public.sp_requests (
  id uuid primary key default gen_random_uuid(),
  author_email text not null default public.sp_email(),   -- 하루 개수 제한과 악용 대응용. 아래에서 화면(API)으로는 읽지 못하게 막는다.
  message text not null check (char_length(trim(message)) between 1 and 500),
  status text not null default 'new' check (status in ('new', 'seen', 'done')),   -- 요청 중, 요청 확인, 해결
  status_at timestamptz,
  created_at timestamptz not null default now()
);
create index sp_requests_at on public.sp_requests(created_at desc);
create index sp_requests_author on public.sp_requests(author_email, created_at);

create function public.sp_requests_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then new.status_at := now(); end if;
    return new;
  end if;
  if (select count(*) from public.sp_requests where author_email = new.author_email and created_at > now() - interval '1 day') >= 10 then
    raise exception '민원은 하루에 10개까지 남길 수 있습니다.';
  end if;
  return new;
end $$;
create trigger sp_requests_guard before insert or update on public.sp_requests for each row execute function public.sp_requests_guard();
revoke execute on function public.sp_requests_guard() from public, anon, authenticated;
-- 누가 진행 상황을 바꾸거나 지웠는지 기록한다 (기록은 화면에서 볼 수 없다)
create trigger sp_log after update or delete on public.sp_requests for each row execute function public.sp_write_log();

alter table public.sp_requests enable row level security;
revoke all on public.sp_requests from public, anon, authenticated;
grant select (id, message, status, status_at, created_at), insert (message), update (status), delete on public.sp_requests to authenticated;
create policy req_read on public.sp_requests for select to authenticated using (public.sp_is_member());
create policy req_add  on public.sp_requests for insert to authenticated with check (public.sp_is_member() and author_email = public.sp_email());
create policy req_edit on public.sp_requests for update to authenticated using (public.sp_is_teacher() or public.sp_is_admin()) with check (public.sp_is_teacher() or public.sp_is_admin());
create policy req_del  on public.sp_requests for delete to authenticated using (public.sp_is_teacher() or public.sp_is_admin());

-- 민원이 방명록을 대신한다. 옛 방명록 표는 닫아 둔다.
revoke all on public.sp_guestbook from public, anon, authenticated;
commit;
