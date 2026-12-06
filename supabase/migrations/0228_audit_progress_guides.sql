-- 0228 감사 진행 현황 — 조회서 안내담당 두 칸 · 타처재고/변호사 「미정」 · FY2026 담당을 엑셀 「관리총괄」에서(사용자 2026-12-07).
--   · 금융기관조회서 안내담당(bank_guide) · 채권채무조회서 안내담당(ar_guide) — 원본 거래처관리등_FY26.xlsx [관리총괄] L·M 열
--   · 타처재고·변호사 inv_na / law_na: null = 미정(처음 값), true = 해당없음, false = 해당
--   · FY2026 줄에 보고서담당(R) · 심리담당(S) · 안내담당(L·M)을 채운다. 인코어는 12월 외감 줄(6월 임의 줄은 끝난 일).
--     새로 만드는 줄은 화면의 처음 값과 같게 — 임의·PAPER 는 다트공시 n/a, 전기 부수 = 작년 인쇄부수.
alter table public.audit_progress add column if not exists bank_guide text;
alter table public.audit_progress add column if not exists ar_guide text;
comment on column public.audit_progress.bank_guide is '금융기관조회서 안내담당(회사에 안내하는 사람)';
comment on column public.audit_progress.ar_guide is '채권채무조회서 안내담당';
alter table public.audit_progress alter column inv_na drop not null, alter column inv_na set default null;
alter table public.audit_progress alter column law_na drop not null, alter column law_na set default null;
comment on column public.audit_progress.inv_na is '타처재고 — null 미정 · true 해당없음 · false 해당';
comment on column public.audit_progress.law_na is '변호사 조회서 — null 미정 · true 해당없음 · false 해당';

-- 올해 아직 아무도 정하지 않은 타처재고·변호사는 미정으로
update public.audit_progress set inv_na = null where fiscal_year = 2026 and inv_na is true and inv_sent is null and inv_recv is null;
update public.audit_progress set law_na = null where fiscal_year = 2026 and law_na is true and law_sent is null and law_recv is null;

insert into public.audit_progress (fiscal_year, entity_id, na, bank_guide, ar_guide, report_owner, review_owner, prior_copies)
select 2026, e.id, v.na::text[], v.bg, v.ag, v.ro, v.rv, prev.print_copies
from (values
 ('윤성에프앤씨','{}','김준성','정우철','조현규','품질관리실'),
 ('세원특수금속','{}','김준성','정우철','조현규','품질관리실'),
 ('에스씨티','{}','김준성','정우철','김준성','품질관리실'),
 ('명진산업개발','{}','정우철','정우철','정우철','자체리뷰'),
 ('평안정공','{}','김준성','정우철','김준성','추원식'),
 ('에이치앤아비즈','{}','김준성','정우철','김준성','추원식'),
 ('제이스튜디오','{}','김준성','정우철','정우철','품질관리실'),
 ('더그림엔터테인먼트','{}','김준성','정우철','정우철','품질관리실'),
 ('알티스트','{}','김준성','정우철','정우철','박태욱'),
 ('휴식','{}','김준성','정우철','정우철','박태욱'),
 ('백련','{}','정우철','김준성','조현규','박태욱'),
 ('로이비쥬얼','{}','김준성','김준성','김준성','품질관리실'),
 ('태양빛','{}','김준성','정우철','정우철','자체리뷰'),
 ('주원이노베이션','{}','김준성','정우철','정우철','자체리뷰'),
 ('인코어','{}','정우철','김준성','조현규','품질관리실'),
 ('오톰','{}','김준성','정우철','정우철','품질관리실'),
 ('라이언로켓','{dart}','정우철','정우철','정우철','자체리뷰'),
 ('마크베이스','{dart}','김준성','김준성','김준성','자체리뷰'),
 ('이니어스제1호블라인드','{dart}','정우철','정우철','정우철','자체리뷰'),
 ('대양이티에스','{dart}','정우철','김준성','윤영미','자체리뷰'),
 ('유니퓨전','{dart}','정우철','김준성','윤영미','자체리뷰'),
 ('헬릭스','{dart}','정우철','김준성','윤영미','자체리뷰'),
 ('오큘러스제1호','{dart}','정우철','정우철','정우철','자체리뷰'),
 ('오큘러스제2호','{dart}','정우철','정우철','정우철','자체리뷰'),
 ('오큘러스제3호','{dart}','정우철','정우철','정우철','자체리뷰'),
 ('에스티이차전지성장투자목적회사','{dart}','정우철','정우철','김준성','자체리뷰'),
 ('알엑스씨','{dart}','정우철','정우철','정우철','자체리뷰'),
 ('이니어스인파라다이스','{dart}','정우철','정우철','정우철','자체리뷰'),
 ('이니어스인프라하','{dart}','정우철','정우철','정우철','자체리뷰'),
 ('엔에이치투자증권이니어스현대투자제1호사모투자합자회사','{dart}','정우철','정우철','정우철','자체리뷰')
) as v(name, na, bg, ag, ro, rv)
join public.biz_entity e on e.name = v.name
 and exists (select 1 from public.biz_sales_contract c where c.entity_id = e.id and c.category_code = 'AUD.AUDIT' and c.fiscal_year = 2026)
left join public.audit_progress prev on prev.fiscal_year = 2025 and prev.entity_id = e.id
on conflict (fiscal_year, entity_id) do update set
  bank_guide = excluded.bank_guide, ar_guide = excluded.ar_guide,
  report_owner = excluded.report_owner, review_owner = excluded.review_owner;
