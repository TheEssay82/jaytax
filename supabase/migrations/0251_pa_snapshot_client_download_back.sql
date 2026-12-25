-- 0250 되돌림(대표님 2026-12-26) — 회사도 「회사 공개」 판(DSD · 정산표 WTB)을 내려받는다.
-- DSD 는 회사가 공시할 결과물이고, WTB 는 감사인이 주석 기초자료(backdata)를 엑셀로 요구하면 회사가 넘겨야 한다.
-- 회사가 받을 판은 「회사 공개」로 인덕이 고른다(비공개 판은 회사가 읽지 못함 — 0243 과 같음).
create or replace function public.pa_file_path_ok(p_name text, p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.pa_staff() then (not p_write or public.pa_staff_w())
                                and exists (select 1 from public.pa_room r where r.key = split_part(p_name, '/', 1))
    when split_part(p_name, '/', 2) = 'snapshots' then
         not p_write and public.pa_client(split_part(p_name, '/', 1))
         and exists (select 1 from public.pa_snapshot s where s.path = p_name and s.is_public)
    else split_part(p_name, '/', 2) = 'requests'
         and (case when p_write then public.pa_client_w(split_part(p_name, '/', 1)) else public.pa_client(split_part(p_name, '/', 1)) end)
         and exists (select 1 from public.pa_request q
                     where q.id::text = split_part(p_name, '/', 3) and q.room_key = split_part(p_name, '/', 1)
                       and (not p_write or not q.closed))
  end;
$$;

revoke all on function public.pa_file_path_ok(text, boolean) from public, anon;
grant execute on function public.pa_file_path_ok(text, boolean) to authenticated;
