// 주석·DSD 작업 단위를 읽고 쓰는 일. 규칙과 표준 틀은 dsdNotes.ts 에 있다.
//
// ⚠️ **재무제표 파일은 여기로 오지 않는다.** 엑셀도 DSD 도 브라우저 안에서 열고 끝낸다.
//    이 표에 남는 것은 「어느 회사의 어느 해를 다루는가」와 주석 목록뿐이다.
import { supabase } from './supabase';
import { renumber, cloneForNextYear, type Basis, type NoteRow } from './dsdNotes';
import type { SheetLayout } from './notePick';
import { removeNoteBookOf } from './dsdBookApi';
import { listAuditKinds } from './gwpQcApi';
import type { AuditKind } from './auditKind';

export type { Basis, NoteRow, NoteSource, NoteStatus } from './dsdNotes';
export type { SheetLayout } from './notePick';

export interface Engagement {
  id: string;
  entityId: string;
  entityName: string;
  entityCode: string | null;
  fy: number;
  scope: '별도' | '연결';
  termNo: number | null;
  periodFrom: string | null;
  periodTo: string | null;
  basis: Basis;
  moneyUnit: '천원' | '원';
  status: '준비' | '진행' | '완료';
  note: string | null;
  noteCount: number;
  /** 켜 둔 주석 · 그 가운데 작업완료 — 거래처 목록의 진행 색(2026-10-05). */
  onCount: number;
  doneCount: number;
  /** 외부인에게 보여 주는 시연용 건인가. 진짜 거래처는 외부인에게 한 줄도 안 보인다. */
  isDemo: boolean;
  /** 엑셀 시트 구성 — 주석별 시트('sheets') 또는 한 시트 종단형('long'). ②③④ 가 함께 읽는다. */
  sheetLayout: SheetLayout;
}

type EngRow = {
  id: string; entity_id: string; fy: number; scope: '별도' | '연결';
  term_no: number | null; period_from: string | null; period_to: string | null;
  basis: Basis; money_unit: '천원' | '원'; status: '준비' | '진행' | '완료'; note: string | null;
  is_demo: boolean;
  sheet_layout: string | null;
  biz_entity: { name: string; code: string | null } | null;
  dsd_note: { count: number }[] | null;
  on_notes?: { count: number }[] | null;
  done_notes?: { count: number }[] | null;
};

function toEng(r: EngRow): Engagement {
  return {
    id: r.id,
    entityId: r.entity_id,
    entityName: r.biz_entity?.name ?? '(이름 없음)',
    entityCode: r.biz_entity?.code ?? null,
    fy: r.fy,
    scope: r.scope,
    termNo: r.term_no,
    periodFrom: r.period_from,
    periodTo: r.period_to,
    basis: r.basis,
    moneyUnit: r.money_unit,
    status: r.status,
    note: r.note,
    noteCount: r.dsd_note?.[0]?.count ?? 0,
    onCount: r.on_notes?.[0]?.count ?? r.dsd_note?.[0]?.count ?? 0,
    doneCount: r.done_notes?.[0]?.count ?? 0,
    isDemo: r.is_demo === true,
    sheetLayout: r.sheet_layout === 'long' ? 'long' : 'sheets',
  };
}

const SEL = 'id, entity_id, fy, scope, term_no, period_from, period_to, basis, money_unit, status, note,'
  + ' is_demo, sheet_layout, biz_entity(name, code), dsd_note(count)';
/** 목록용 — 켜 둔 주석·작업완료 수를 함께(별칭으로 같은 표를 두 번, 각자 거른다). */
const SEL_LIST = `${SEL}, on_notes:dsd_note(count), done_notes:dsd_note(count)`;

export async function listEngagements(): Promise<Engagement[]> {
  const { data, error } = await supabase
    .from('dsd_engagement')
    .select(SEL_LIST)
    .eq('on_notes.enabled', true)
    .eq('done_notes.enabled', true)
    .eq('done_notes.status', '작업완료')
    // 시연용은 **맨 뒤**로. 실무에서 먼저 뜰 까닭이 없다 — 만든 지 가장 최근이라
    // 그냥 두면 목록 맨 앞에 앉는다(2026-09-14).
    .order('is_demo', { ascending: true })
    .order('fy', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as unknown as EngRow[]).map(toEng);
}

export interface NewEngagement {
  entityId: string; fy: number; scope: '별도' | '연결';
  termNo: number | null; periodFrom: string; periodTo: string;
  basis: Basis; moneyUnit: '천원' | '원'; note?: string;
  /** 엑셀 시트 구성. 만들 때 정하고 ②③④ 가 함께 읽는다 — 도중에 바꾸면 자리가 어긋난다. */
  sheetLayout: SheetLayout;
  /** 무엇으로 주석 목록을 채울까 — 앞 해 복제 / 작년 DSD 파일 / 표준 틀 / 비워 두기. */
  seed: 'previous' | 'file' | 'empty';
  /** seed 가 'file' 일 때 — 화면에서 .dsd 를 읽어 만든 목록. 파일 자체는 올라오지 않는다. */
  seedRows?: NoteRow[];
}

/**
 * **감사계약(또는 결산지원 계약)이 있는 거래처**만 — 이 시스템이 다루는 대상이다.
 *
 * 회계감사(AUD.AUDIT)는 감사team 의 leaf 하나뿐이라 코드로 가른다. 용역·평가 계약만 있는
 * 거래처는 감사보고서를 만들지 않으므로 목록에 내놓지 않는다.
 */
export async function listAuditEntityIds(): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('biz_sales_contract')
    .select('entity_id')
    .eq('team', '감사team')
    // 결산지원(AUD.SVC.CON.CLOSE)도 주석·DSD 를 만든다 — 넵튠(결산지원 방)이 감사계약 없이 목록에서 빠져
    // 「만들기를 눌러도 반응이 없다」로 보였다(2026-12-22).
    .in('category_code', ['AUD.AUDIT', 'AUD.SVC.CON.CLOSE']);
  if (error) throw error;
  return new Set(((data ?? []) as { entity_id: string }[]).map((r) => r.entity_id));
}

/**
 * 목록 거르기용 — 회사별 감사 구분(상장·외감·임의·PEF·SPC)과 책임회계사(계약 cpa).
 * 구분은 감사 진행 현황과 같은 순서(그 줄에 적은 것 → 기말감사일정·계약 비고 → 다음 해 → 앞 해),
 * 담당은 그해 계약 → 다음 해 계약 → 그 회사의 감사팀 다른 계약(용역 등, 최근 것) — 감사계약이 없는 해(나래나노텍 FY2025)도 담당이 잡힌다. 못 읽는 계정(외부인·체험)은 빈 표 — 화면이 거르기 줄을 숨긴다.
 */
export type DsdFacetOf = (fy: number, entityId: string) => { kind: AuditKind | null; cpa: string | null };
export async function listDsdFacets(fys: number[]): Promise<DsdFacetOf> {
  if (!fys.length) return () => ({ kind: null, cpa: null });
  const all = [...new Set(fys.flatMap((y) => [y - 1, y, y + 1]))];
  const [kinds, con, prog, other] = await Promise.all([
    listAuditKinds(all).catch(() => new Map<string, AuditKind>()),
    supabase.from('biz_sales_contract').select('entity_id, cpa, fiscal_year').eq('category_code', 'AUD.AUDIT').in('fiscal_year', all),
    supabase.from('audit_progress').select('entity_id, fiscal_year, kind').in('fiscal_year', fys),
    supabase.from('biz_sales_contract').select('entity_id, cpa, fiscal_year').eq('team', '감사team').not('cpa', 'is', null)
      .order('fiscal_year', { ascending: false, nullsFirst: false }),
  ]);
  const anyCpa = new Map<string, string>();
  for (const c of (other.error ? [] : other.data ?? []) as { entity_id: string; cpa: string | null }[]) {
    if (c.cpa && !anyCpa.has(c.entity_id)) anyCpa.set(c.entity_id, c.cpa);
  }
  const cpa = new Map<string, string>();
  for (const c of (con.error ? [] : con.data ?? []) as { entity_id: string; cpa: string | null; fiscal_year: number }[]) {
    const k = `${c.fiscal_year}:${c.entity_id}`;
    if (c.cpa && !cpa.has(k)) cpa.set(k, c.cpa);
  }
  const own = new Map<string, AuditKind>();
  for (const r of (prog.error ? [] : prog.data ?? []) as { entity_id: string; fiscal_year: number; kind: string | null }[]) {
    if (r.kind) own.set(`${r.fiscal_year}:${r.entity_id}`, r.kind as AuditKind);
  }
  return (y, id) => {
    const at = (n: number) => `${n}:${id}`;
    return {
      kind: own.get(at(y)) ?? kinds.get(at(y)) ?? kinds.get(at(y + 1)) ?? kinds.get(at(y - 1)) ?? null,
      cpa: cpa.get(at(y)) ?? cpa.get(at(y + 1)) ?? anyCpa.get(id) ?? null,
    };
  };
}

/**
 * 작업 단위를 만들고 **주석 목록까지 채운다.**
 *
 * 빈 목록으로 만들어 두면 결국 손으로 40줄을 넣게 된다. 그래서 만들 때 씨앗을 고르게 했다 —
 * 표준 틀(명진·넵튠 실물에서 뽑은 것)이나 **앞 해 것 복제**다. 복제가 이 시스템의 값어치가
 * 쌓이는 자리다: 코드·시트·작성주체·담당이 그대로 따라오고 진행상태만 비워진다.
 */
export async function createEngagement(v: NewEngagement): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('dsd_engagement')
    .insert({
      entity_id: v.entityId, fy: v.fy, scope: v.scope, term_no: v.termNo,
      period_from: v.periodFrom, period_to: v.periodTo,
      basis: v.basis, money_unit: v.moneyUnit, note: v.note ?? null,
      sheet_layout: v.sheetLayout,
      created_by: user?.id ?? null, updated_by: user?.id ?? null,
    })
    .select('id')
    .single();
  if (error) throw error;
  const id = (data as { id: string }).id;

  let seeded: NoteRow[] = [];
  if (v.seed === 'file') {
    seeded = v.seedRows ?? [];
  } else if (v.seed === 'previous') {
    const prev = await findEngagement(v.entityId, v.fy - 1, v.scope);
    seeded = prev ? cloneForNextYear(await listNotes(prev.id)) : [];
  }
  if (seeded.length) await replaceNotes(id, seeded);
  return id;
}

export async function findEngagement(entityId: string, fy: number, scope: string): Promise<Engagement | null> {
  const { data, error } = await supabase
    .from('dsd_engagement').select(SEL)
    .eq('entity_id', entityId).eq('fy', fy).eq('scope', scope)
    .maybeSingle();
  if (error) throw error;
  return data ? toEng(data as unknown as EngRow) : null;
}

export async function updateEngagement(id: string, patch: Partial<{
  termNo: number | null; periodFrom: string; periodTo: string;
  basis: Basis; moneyUnit: '천원' | '원'; status: '준비' | '진행' | '완료'; note: string | null;
  sheetLayout: SheetLayout;
}>): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const row: Record<string, unknown> = { updated_by: user?.id ?? null };
  if (patch.termNo !== undefined) row.term_no = patch.termNo;
  if (patch.periodFrom !== undefined) row.period_from = patch.periodFrom;
  if (patch.periodTo !== undefined) row.period_to = patch.periodTo;
  if (patch.basis !== undefined) row.basis = patch.basis;
  if (patch.moneyUnit !== undefined) row.money_unit = patch.moneyUnit;
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.note !== undefined) row.note = patch.note;
  if (patch.sheetLayout !== undefined) row.sheet_layout = patch.sheetLayout;
  const { error } = await supabase.from('dsd_engagement').update(row).eq('id', id);
  if (error) throw error;
}

/**
 * 이 건을 외부인에게 보여 줄지 정한다 — **최고관리자만** 만지는 스위치다.
 *
 * 켜면 외부인이 ① 에서 이 건과 주석 목록을 **읽을 수 있다**(쓰기는 여전히 막힌다).
 * 진짜 거래처에는 절대 켜지 않는다 — 켜는 순간 그 회사 이름과 주석 목록이 외부인에게
 * 보인다. 시연용으로 만든 가짜 거래처에만 켠다.
 */
export async function setDemo(id: string, on: boolean): Promise<void> {
  const { error } = await supabase.from('dsd_engagement').update({ is_demo: on }).eq('id', id);
  if (error) throw error;
}

/** 되돌릴 수 없다 — 화면에서 확인창을 거친 뒤에만 부른다. */
export async function deleteEngagement(id: string): Promise<void> {
  // 표준주석엑셀 파일은 cascade 로 안 지워진다(Storage) — 먼저 치운다.
  await removeNoteBookOf(id);
  const { error } = await supabase.from('dsd_engagement').delete().eq('id', id);
  if (error) throw error;
}

type NoteDbRow = {
  code: string; no: number | null; title: string; sheet: string | null;
  enabled: boolean; source: '감사인' | '회사'; assignee: string | null;
  status: NoteRow['status']; memo: string | null; sort_order: number;
};

export async function listNotes(engagementId: string): Promise<NoteRow[]> {
  const { data, error } = await supabase
    .from('dsd_note')
    .select('code, no, title, sheet, enabled, source, assignee, status, memo, sort_order')
    .eq('engagement_id', engagementId)
    .order('sort_order');
  if (error) throw error;
  return ((data ?? []) as NoteDbRow[]).map((r) => ({
    code: r.code, no: r.no, title: r.title, sheet: r.sheet,
    enabled: r.enabled, source: r.source, assignee: r.assignee,
    status: r.status, memo: r.memo, sortOrder: r.sort_order,
  }));
}

/**
 * 주석 목록을 통째로 갈아끼운다.
 *
 * 한 줄씩 고치지 않는 이유: 주석을 켜고 끄면 **번호가 통째로 다시 매겨진다**(renumber).
 * 부분 갱신으로는 그 재배열을 맞추기 어렵고, 40줄짜리라 한 번에 쓰는 편이 단순하다.
 */
export async function replaceNotes(engagementId: string, rows: NoteRow[]): Promise<void> {
  const fixed = renumber(rows);
  const { error: delErr } = await supabase.from('dsd_note').delete().eq('engagement_id', engagementId);
  if (delErr) throw delErr;
  if (!fixed.length) return;
  const { error } = await supabase.from('dsd_note').insert(fixed.map((r) => ({
    engagement_id: engagementId,
    code: r.code, no: r.no, title: r.title, sheet: r.sheet ?? null,
    enabled: r.enabled, source: r.source, assignee: r.assignee ?? null,
    status: r.status, memo: r.memo ?? null, sort_order: r.sortOrder,
  })));
  if (error) throw error;
}
