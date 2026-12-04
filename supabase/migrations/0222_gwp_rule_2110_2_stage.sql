-- 2110-2 계약후 감사위험 재평가 — 계획(1차)이 아니라 기말감사 시작 전(2차)에 작성·업로드(사용자 2026-12-05).
-- 단계 어휘(계획·중간·기말·공통)에서 「기말」로, 비고에 2차라고 적는다. 마감 로직은 gwpStageClose.STAGE_MOVED.
update public.gwp_paper_rule
   set stages = array['기말'],
       note = trim(both ' ' from coalesce(note, '') || ' 기말감사 시작 전(2차 확정)에 작성·Audit Lobby 업로드 — 1차 계획조서 업로드에서는 빠짐.')
 where code = '2110-2';
