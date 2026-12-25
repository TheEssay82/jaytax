-- 결산지원 방 — 회사는 판(정산표 엔진 · DSD) 파일을 내려받지 못한다(대표님 2026-12-26).
-- 「회사 공개」 판은 화면(읽은 요약: 숫자 · 검증 · 주석 진행)으로만 보이고, 엔진 엑셀 원본(수식 · 인덕 작업 시트)은 넘기지 않는다.
-- 0243 의 snapshots 갈래를 닫는다 — 직원 갈래 · 요청 건 파일 갈래는 그대로.
create or replace function public.pa_file_path_ok(p_name text, p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.pa_staff() then (not p_write or public.pa_staff_w())
                                and exists (select 1 from public.pa_room r where r.key = split_part(p_name, '/', 1))
    when split_part(p_name, '/', 2) = 'snapshots' then false
    else split_part(p_name, '/', 2) = 'requests'
         and (case when p_write then public.pa_client_w(split_part(p_name, '/', 1)) else public.pa_client(split_part(p_name, '/', 1)) end)
         and exists (select 1 from public.pa_request q
                     where q.id::text = split_part(p_name, '/', 3) and q.room_key = split_part(p_name, '/', 1)
                       and (not p_write or not q.closed))
  end;
$$;

revoke all on function public.pa_file_path_ok(text, boolean) from public, anon;
grant execute on function public.pa_file_path_ok(text, boolean) to authenticated;
