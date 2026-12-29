-- 새 화면을 공개한 뒤 적용한다: 민원의 정확한 시각을 읽지 못하게 막는다.
revoke select (created_at) on public.sp_requests from authenticated;
