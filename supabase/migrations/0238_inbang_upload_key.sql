-- [인당] 지출결의서 1-b — 본인 올리기 열쇠 발급(설계 docs/지출결의서/설계.md 4.2).
-- 열쇠는 이 함수가 한 번만 돌려준다. DB 엔 sha256 만 남는다. 다시 만들면 예전 단추는 바로 못 쓴다.
-- 본인(inbang_member.profile_id = 로그인 계정)만 자기 열쇠를 만든다. 남의 열쇠는 ④ 대상자(1-d)에서.

create or replace function public.ev_issue_key()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id  uuid;
  v_key text;
begin
  select id into v_id from inbang_member where profile_id = auth.uid() and active;
  if v_id is null then
    raise exception '[인당] 지출결의서 대상자로 등록되지 않았습니다';
  end if;
  v_key := encode(extensions.gen_random_bytes(24), 'hex');
  update inbang_member
     set upload_key_hash = encode(extensions.digest(v_key, 'sha256'), 'hex'),
         key_issued_at   = now()
   where id = v_id;
  perform log_access('ev_issue_key', '[인당] 지출결의서 올리기 열쇠', null, null, null, jsonb_build_object('member_id', v_id));
  return v_key;
end $$;

revoke all on function public.ev_issue_key() from public, anon;
grant execute on function public.ev_issue_key() to authenticated;
