-- 방명록: 학교 계정이면 누구나 쓰고, 선생님과 관리자만 읽는다. 삭제는 관리자만.
begin;
create table public.sp_guestbook (
  id uuid primary key default gen_random_uuid(),
  author_email text not null default public.sp_email(),   -- 서버가 채운다. 브라우저는 message만 보낼 수 있다.
  message text not null check (char_length(trim(message)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index sp_guestbook_at on public.sp_guestbook(created_at desc);
create index sp_guestbook_author on public.sp_guestbook(author_email, created_at);

create function public.sp_guestbook_limit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.sp_guestbook where author_email = new.author_email and created_at > now() - interval '1 day') >= 10 then
    raise exception '방명록은 하루에 10개까지 남길 수 있습니다.';
  end if;
  return new;
end $$;
create trigger sp_guestbook_limit before insert on public.sp_guestbook for each row execute function public.sp_guestbook_limit();
revoke execute on function public.sp_guestbook_limit() from public, anon, authenticated;

alter table public.sp_guestbook enable row level security;
revoke all on public.sp_guestbook from public, anon, authenticated;
grant select, insert (message), delete on public.sp_guestbook to authenticated;
create policy guest_add  on public.sp_guestbook for insert to authenticated with check (public.sp_is_member() and author_email = public.sp_email());
create policy guest_read on public.sp_guestbook for select to authenticated using (public.sp_is_teacher() or public.sp_is_admin());
create policy guest_del  on public.sp_guestbook for delete to authenticated using (public.sp_is_admin());
commit;
