// 감사 진행 현황 — 읽고 쓰기(마이그 0224, 사용자 2026-12-06). 계산은 auditProgress.ts.
//
// 줄 = 그해 회계감사 계약(AUD.AUDIT)이 있는 회사 + audit_progress 에 적힌 회사(작년 실적처럼 계약이 없어도).
// 가져오는 것: 구분(기말감사일정→계약 비고) · 필드 날짜(기말감사일정) · 금융기관 조회서(조회서 메뉴) ·
//             일반조서 단계·Lobby/IBCENTER(일반조서 관리) · 책임회계사(계약).
import { supabase } from './supabase';
import { listAuditKinds } from './gwpQcApi';
import { usesLobby, type AuditKind } from './auditKind';
import { EMPTY_REC, type ProgressRec, type ConfAr, type ConfBank, type BankTally } from './auditProgress';

export interface ProgressRow {
  entityId: string;
  company: string;
  kind: AuditKind;
  cpa: string | null;                 // 책임회계사(계약)
  hasContract: boolean;
  /** 기말감사일정 작업 줄 — 작업 이름과 배정한 날 */
  schedule: { task: string; days: string[] }[];
  /** 금융기관 조회서 — 조회처 수 · 발송 · 회수 (세트가 없으면 null). company = 조회서에 적힌 거래처명(📊 조회현황으로 건너갈 때 거르는 글자) */
  bank: (BankTally & { company: string }) | null;
  /** 일반조서 — 작업 건이 없으면 null. confirmed = 확정한 단계, closed = 3차 마감(외감: Lobby 3차 / 임의·PAPER: IBCENTER 첨부) */
  gwp: { engagementId: string; confirmed: number[]; closed3: boolean } | null;
  rec: ProgressRec;
  saved: boolean;
}

type Rec = Record<string, unknown>;
const toRec = (r: Rec): ProgressRec => ({
  reportOwner: (r.report_owner as string) ?? null, reviewOwner: (r.review_owner as string) ?? null,
  bankGuide: (r.bank_guide as string) ?? null, arGuide: (r.ar_guide as string) ?? null,
  confAr: (r.conf_ar as ConfAr) ?? null, confBank: (r.conf_bank as ConfBank) ?? null,
  invNa: (r.inv_na as boolean | null) ?? null, invSent: (r.inv_sent as number) ?? null, invRecv: (r.inv_recv as number) ?? null,
  lawNa: (r.law_na as boolean | null) ?? null, lawSent: (r.law_sent as number) ?? null, lawRecv: (r.law_recv as number) ?? null,
  boardDate: (r.board_date as string) ?? null, agmDate: (r.agm_date as string) ?? null,
  reviewReq: (r.review_req as string) ?? null, reviewDone: (r.review_done as string) ?? null,
  reportDate: (r.report_date as string) ?? null, printedOn: (r.printed_on as string) ?? null, dartOn: (r.dart_on as string) ?? null,
  na: (r.na as string[]) ?? [], repLetter: (r.rep_letter as '발송' | '수령완료') ?? null,
  printCopies: (r.print_copies as number) ?? null, priorCopies: (r.prior_copies as number) ?? null, firmCopy: r.firm_copy !== false,
  note: (r.note as string) ?? null, contractDate: (r.contract_date as string) ?? null,
});
const COLS: Record<keyof ProgressRec, string> = {
  reportOwner: 'report_owner', reviewOwner: 'review_owner', bankGuide: 'bank_guide', arGuide: 'ar_guide', confAr: 'conf_ar', confBank: 'conf_bank',
  invNa: 'inv_na', invSent: 'inv_sent', invRecv: 'inv_recv', lawNa: 'law_na', lawSent: 'law_sent', lawRecv: 'law_recv',
  boardDate: 'board_date', agmDate: 'agm_date', reviewReq: 'review_req', reviewDone: 'review_done',
  reportDate: 'report_date', printedOn: 'printed_on', dartOn: 'dart_on', na: 'na', repLetter: 'rep_letter',
  printCopies: 'print_copies', priorCopies: 'prior_copies', firmCopy: 'firm_copy', note: 'note', contractDate: 'contract_date',
};

function must<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []) as T;
}

/**
 * 아직 적지 않은 줄의 처음 값 — 임의·PAPER 는 다트공시 n/a, 작년 줄이 있으면 보고서·심리·조회서 안내담당을 이어받고
 * 작년 인쇄부수를 전기 부수로. (처음 저장할 때 함께 남는다)
 */
function firstRec(kind: AuditKind, prev: Rec | undefined): ProgressRec {
  const p = prev ? toRec(prev) : null;
  return {
    ...EMPTY_REC, na: usesLobby(kind) ? [] : ['dart'],
    reportOwner: p?.reportOwner ?? null, reviewOwner: p?.reviewOwner ?? null,
    bankGuide: p?.bankGuide ?? null, arGuide: p?.arGuide ?? null, priorCopies: p?.printCopies ?? null,
  };
}

export async function loadProgress(fy: number): Promise<ProgressRow[]> {
  const [con, prog, sch, kinds, engs, other] = await Promise.all([
    supabase.from('biz_sales_contract').select('entity_id, cpa, fiscal_year').eq('category_code', 'AUD.AUDIT').in('fiscal_year', [fy, fy + 1]),
    supabase.from('audit_progress').select('*').in('fiscal_year', [fy - 1, fy]),
    supabase.from('audit_schedule_item').select('id, entity_id, task').eq('fiscal_year', fy),
    listAuditKinds([fy - 1, fy, fy + 1]),
    supabase.from('dsd_engagement').select('id, entity_id, scope, is_demo').eq('fy', fy),
    // 감사계약이 없는 해(나래나노텍 FY2025)는 그 회사의 감사팀 다른 계약(용역 등, 최근 것) 담당으로 — 주석·DSD 거르기와 같은 규칙
    supabase.from('biz_sales_contract').select('entity_id, cpa, fiscal_year').eq('team', '감사team').not('cpa', 'is', null)
      .order('fiscal_year', { ascending: false, nullsFirst: false }),
  ]);
  const cpaAny = new Map<string, string>();
  for (const c of (other.error ? [] : other.data ?? []) as { entity_id: string; cpa: string | null }[]) if (c.cpa && !cpaAny.has(c.entity_id)) cpaAny.set(c.entity_id, c.cpa);
  const cAll = must(con) as { entity_id: string; cpa: string | null; fiscal_year: number }[];
  const cRows = cAll.filter((c) => c.fiscal_year === fy);
  const pAll = must(prog) as Rec[];
  const pRows = pAll.filter((r) => r.fiscal_year === fy);
  const prevBy = new Map(pAll.filter((r) => r.fiscal_year === fy - 1).map((r) => [r.entity_id as string, r]));
  const sRows = must(sch) as { id: string; entity_id: string | null; task: string }[];
  const eRows = (must(engs) as { id: string; entity_id: string; scope: string; is_demo: boolean | null }[]).filter((e) => !e.is_demo);

  const ids = [...new Set([...cRows.map((r) => r.entity_id), ...pRows.map((r) => r.entity_id as string)])];
  if (!ids.length) return [];

  // 이름 · 배정한 날 · 조회서 · 일반조서 — 회사가 정해진 뒤
  const engIds = eRows.filter((e) => ids.includes(e.entity_id)).sort((a, b) => (a.scope === '별도' ? -1 : 0) - (b.scope === '별도' ? -1 : 0));
  const [ents, days, conf, ev, lob] = await Promise.all([
    supabase.from('biz_entity').select('id, name').in('id', ids),
    sRows.length ? supabase.from('audit_schedule_day').select('item_id, day').in('item_id', sRows.map((s) => s.id)) : Promise.resolve({ data: [], error: null }),
    supabase.from('confirmations').select('id, company_name, status, doc_clients(entity_id), confirmation_items(sent, collect_status, method, is_electronic)').eq('fiscal_year', fy),
    engIds.length ? supabase.from('gwp_stage_event').select('engagement_id, stage, action').in('engagement_id', engIds.map((e) => e.id)).order('created_at') : Promise.resolve({ data: [], error: null }),
    engIds.length ? supabase.from('gwp_lobby').select('engagement_id, stage, uploaded_on').in('engagement_id', engIds.map((e) => e.id)) : Promise.resolve({ data: [], error: null }),
  ]);
  const name = new Map((must(ents) as { id: string; name: string }[]).map((e) => [e.id, e.name]));
  const dayBy = new Map<string, string[]>();
  for (const d of must(days) as { item_id: string; day: string }[]) dayBy.set(d.item_id, [...(dayBy.get(d.item_id) ?? []), d.day]);
  // 조회서는 기장팀도 쓰는 표라 못 읽으면 비운다.
  const bankBy = new Map<string, BankTally & { company: string }>();
  if (!conf.error) {
    for (const c of (conf.data ?? []) as unknown as { company_name: string | null; status: string | null; doc_clients: { entity_id: string | null } | null; confirmation_items: { sent: boolean; collect_status: string | null; method: string | null; is_electronic: boolean }[] }[]) {
      const id = c.doc_clients?.entity_id; if (!id) continue;
      const it = c.confirmation_items ?? [];
      // 전자 = 전자조회, 실물 = 우편 · FAX(method 가 비면 is_electronic 으로)
      const el = it.filter((x) => (x.method ?? (x.is_electronic ? '전자' : '우편')) === '전자');
      const pa = it.filter((x) => !el.includes(x));
      bankBy.set(id, {
        total: it.length, sent: it.filter((x) => x.sent).length, recv: it.filter((x) => x.collect_status === '회수완료').length,
        elec: el.length, elecSent: el.filter((x) => x.sent).length, paper: pa.length, paperSent: pa.filter((x) => x.sent).length, listDone: c.status === '등록완료',
        company: c.company_name ?? '',
      });
    }
  }
  // 확정 = 단계별 마지막 사건이 「확정」(「확정 취소」가 뒤에 오면 아님)
  const lastAct = new Map<string, string>();
  for (const e of must(ev) as { engagement_id: string; stage: number; action: string }[]) lastAct.set(`${e.engagement_id}:${e.stage}`, e.action);
  const up3 = new Set((must(lob) as { engagement_id: string; stage: number; uploaded_on: string | null }[]).filter((l) => l.stage === 3 && l.uploaded_on).map((l) => l.engagement_id));

  const cpaBy = new Map<string, string | null>();
  for (const c of cRows) if (!cpaBy.get(c.entity_id)) cpaBy.set(c.entity_id, c.cpa);
  // 계약이 없는 해(작년 실적)는 다음 해 계약의 책임회계사로
  const cpaNext = new Map<string, string | null>();
  for (const c of cAll) if (c.fiscal_year === fy + 1 && !cpaNext.get(c.entity_id)) cpaNext.set(c.entity_id, c.cpa);
  const recBy = new Map(pRows.map((r) => [r.entity_id as string, r]));

  return ids.map((id) => {
    // 구분 — 이 줄에 적은 것 → 그해 기말감사일정·계약 → 다음 해 → 앞 해 → 외감
    const kind = ((recBy.get(id)?.kind as AuditKind | null) ?? kinds.get(`${fy}:${id}`) ?? kinds.get(`${fy + 1}:${id}`) ?? kinds.get(`${fy - 1}:${id}`) ?? '외감');
    const eng = engIds.find((e) => e.entity_id === id) ?? null;
    const confirmed = eng ? [1, 2, 3].filter((n) => lastAct.get(`${eng.id}:${n}`) === '확정') : [];
    const r = recBy.get(id);
    return {
      entityId: id,
      company: name.get(id) ?? '(이름 없음)',
      kind,
      cpa: cpaBy.get(id) ?? cpaNext.get(id) ?? cpaAny.get(id) ?? null,
      hasContract: cpaBy.has(id),
      schedule: sRows.filter((s) => s.entity_id === id).map((s) => ({ task: s.task, days: dayBy.get(s.id) ?? [] })),
      bank: bankBy.get(id) ?? null,
      gwp: eng ? { engagementId: eng.id, confirmed, closed3: confirmed.includes(3) && up3.has(eng.id) } : null,
      rec: r ? toRec(r) : firstRec(kind, prevBy.get(id)),
      saved: !!r,
    };
  }).sort((a, b) => a.company.localeCompare(b.company, 'ko'));
}

/** 한 칸 저장 — 줄이 없으면 만든다 */
export async function saveProgress(fy: number, entityId: string, patch: Partial<ProgressRec>): Promise<void> {
  const row: Rec = { fiscal_year: fy, entity_id: entityId };
  for (const [k, v] of Object.entries(patch)) row[COLS[k as keyof ProgressRec]] = v;
  const { error } = await supabase.from('audit_progress').upsert(row, { onConflict: 'fiscal_year,entity_id' });
  if (error) throw new Error(error.message);
}

/**
 * 한 회사의 그해 줄 — 경영자확인서 카드가 읽는다. 아직 적지 않았으면 처음 값(작년 담당 이어받기)과 saved=false.
 */
export async function getProgressRec(fy: number, entityId: string, kind: AuditKind): Promise<{ rec: ProgressRec; saved: boolean }> {
  const rows = must(await supabase.from('audit_progress').select('*').eq('entity_id', entityId).in('fiscal_year', [fy - 1, fy])) as Rec[];
  const cur = rows.find((r) => r.fiscal_year === fy);
  if (cur) return { rec: toRec(cur), saved: true };
  return { rec: firstRec(kind, rows.find((r) => r.fiscal_year === fy - 1)), saved: false };
}
