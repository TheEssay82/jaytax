-- [인당] 지출결의서 — 전부 보는 사람에 기장팀 김민섭·김동주 추가(사용자 2026-12-15).
-- 내부기장에서 ERP 원장과 대조하는 사람들이다. 보기만 한다(쓰기는 여전히 수집 단추 → ev-ingest 만).
create or replace function public.ev_can_see_member(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.profiles p
    join public.inbang_member m on m.id = p_member
    where p.id = auth.uid() and not coalesce(p.sandbox, false)
      and (p.name in ('정우철', '정남지', '김민섭', '김동주') or p.name = m.basket or m.profile_id = p.id)
  );
$$;
revoke all on function public.ev_can_see_member(uuid) from public, anon;
grant execute on function public.ev_can_see_member(uuid) to authenticated;
