-- 0225 감사 진행 현황 — 구분을 줄에서 정하는 칸 + FY2025 실적(사용자가 준 작년 엑셀 「회계감사」 시트, 2026-12-06).
-- 기말감사일정이 없는 해(작년)는 구분을 여기서 정한다. 감사보고서일 = 심리완료일이라 report_date 는 비운다.
-- 0224 의 inv_na · law_na 기본값을 true 로(대부분 해당사항없음) — 운영 DB 에는 같은 날 바로 적용했다.
alter table public.audit_progress alter column inv_na set default true, alter column law_na set default true;
alter table public.audit_progress add column if not exists kind text check (kind is null or kind in ('상장', '외감', '임의', 'PEF', 'SPC'));
comment on column public.audit_progress.kind is '감사 구분을 이 줄에서 정할 때만(기말감사일정에 없는 해 — 작년 실적 등). 비면 기말감사일정 → 계약 비고.';

insert into public.audit_progress (fiscal_year, entity_id, kind, report_owner, review_owner, review_req, review_done, printed_on, dart_on, board_date, agm_date, na, rep_letter, print_copies, prior_copies, firm_copy)
select 2025, e.id, v.kind, v.ro, v.rv, v.rq::date, v.rd::date, v.pr::date, v.dt::date, v.bd::date, v.agm::date, v.na::text[], v.rl, v.pc, v.pp, true
from (values
 ('나래나노텍','상장','조현규','품질관리실',null,null,null,null,null,null,'{}',null,null,null),
 ('윤성에프앤씨','상장','정우철','품질관리실',null,null,null,null,null,null,'{}',null,null,null),
 ('세원특수금속','외감','조현규','품질관리실',null,null,null,null,null,null,'{}',null,null,null),
 ('ANC','외감','조현규','자체리뷰',null,null,null,null,null,null,'{}',null,null,null),
 ('에스씨티','외감','김준성','품질관리실',null,null,null,null,null,null,'{}',null,null,null),
 ('명진산업개발','외감','정우철','자체리뷰','2026-03-25','2026-03-25','2026-03-25','2026-04-07',null,'2026-03-31','{board}','수령완료',4,4),
 ('평안정공','외감','김준성','황민','2026-03-20','2026-03-20','2026-03-21','2026-04-07',null,'2026-03-31','{board}','수령완료',6,6),
 ('에이치앤아비즈','외감','김준성','황민','2026-02-24','2026-02-27','2026-02-27','2026-04-01','2026-03-30','2026-03-30','{}','수령완료',11,11),
 ('제이스튜디오','외감','정우철','품질관리실','2026-03-11','2026-03-13','2026-03-18','2026-04-07','2026-03-19','2026-03-26','{}','수령완료',11,11),
 ('더그림엔터테인먼트','외감','정우철','품질관리실','2026-03-17','2026-03-18','2026-03-18','2026-04-06','2026-03-18','2026-03-25','{}','수령완료',11,11),
 ('알티스트','외감','정우철','박태욱','2026-03-10','2026-03-11','2026-03-12','2026-04-07','2026-03-24','2026-03-31','{}','수령완료',11,11),
 ('휴식','외감','정우철','박태욱','2026-03-20','2026-03-20','2026-03-21','2026-04-07',null,'2026-03-31','{board}','수령완료',6,6),
 ('백련','외감','조현규','자체리뷰',null,null,null,null,null,null,'{}',null,null,null),
 ('로이비쥬얼','외감','김준성','황민',null,null,null,null,null,null,'{}',null,null,null),
 ('주원이노베이션','외감','정우철','자체리뷰','2026-02-27','2026-02-27','2026-03-09','2026-04-07','2026-03-27','2026-03-27','{}','수령완료',5,5),
 ('라이언로켓','임의','정우철','자체리뷰','2026-02-27','2026-02-27','2026-03-09',null,'2026-03-19','2026-03-20','{dart}','수령완료',3,5),
 ('마크베이스','임의','김준성','자체리뷰',null,null,null,null,null,null,'{dart}',null,null,null),
 ('이니어스제1호블라인드','PEF','정우철','자체리뷰','2026-02-08','2026-02-09','2026-03-09',null,null,'2026-03-31','{board,dart}','수령완료',4,4),
 ('대양이티에스','임의','윤영미','자체리뷰',null,null,null,null,null,null,'{dart}',null,null,null),
 ('유니퓨전','임의','윤영미','자체리뷰',null,null,null,null,null,null,'{dart}',null,null,null),
 ('헬릭스','임의','윤영미','자체리뷰',null,null,null,null,null,null,'{dart}',null,null,null),
 ('오큘러스제1호','PEF','정우철','자체리뷰','2026-02-08','2026-02-09','2026-03-09',null,null,'2026-03-31','{board,dart}','수령완료',4,4),
 ('오큘러스제2호','PEF','정우철','자체리뷰','2026-02-08','2026-02-09','2026-03-09',null,null,'2026-03-31','{board,dart}','수령완료',4,4),
 ('오큘러스제3호','PEF','정우철','자체리뷰','2026-02-08','2026-02-09','2026-03-09',null,null,'2026-03-31','{board,dart}','수령완료',4,4),
 ('에스티이차전지성장투자목적회사','SPC','김준성','자체리뷰','2026-02-08','2026-02-09','2026-03-09',null,null,'2026-03-31','{board,dart}','수령완료',4,4),
 ('알엑스씨','임의','정우철','자체리뷰','2026-02-08','2026-02-09','2026-03-12',null,'2026-03-13','2026-03-31','{dart}','수령완료',6,6),
 ('이니어스인프라하','SPC','정우철','자체리뷰','2026-02-08','2026-02-09','2026-03-09',null,null,'2026-03-31','{board,dart}','수령완료',4,null),
 ('이니어스인파라다이스','SPC','정우철','자체리뷰','2026-02-08','2026-02-09','2026-03-09',null,null,'2026-03-31','{board,dart}','수령완료',4,4)
) v(nm, kind, ro, rv, rq, rd, pr, dt, bd, agm, na, rl, pc, pp)
join public.biz_entity e on e.name = v.nm
on conflict (fiscal_year, entity_id) do nothing;
