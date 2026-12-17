// 감사업무 › 일정·관리 › 📊 감사 진행 현황 — 감사 회사 전체가 어디까지 왔는지(사용자 2026-12-06, 작년 엑셀 「회계감사」 시트).
// 위: 보고서담당별 · 책임회계사별 단계 그래프. 아래: 회사마다 필드 · 일반조서 · 조회서 · 보고서 발행 날짜 · 인쇄.
// 사람이 적는 칸은 audit_progress 에 바로 저장하고, 나머지는 다른 화면에서 가져온다(auditProgressApi.ts).
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Loading from '../common/Loading';
import DateParts from '../common/DateParts';
import { useAuth } from '../../context/AuthContext';
import { defaultAuditFy } from '../../lib/dsdNotes';
import { kindLabel, usesLobby, kindGroupOf, cpaGroupOf, type AuditKind, type KindGroup } from '../../lib/auditKind';
import KindCpaChips from '../common/KindCpaChips';
import {
  AUDIT_PEOPLE, REVIEWERS, CONF_AR, CONF_BANK, bankStatusOf, STEPS, countBy, dartApplies, dartDue, fieldParts, reportDateOf, reviewDue, stepOf, warningsOf,
  type ProgressRec, type ConfBank,
} from '../../lib/auditProgress';
import { loadProgress, saveProgress, type ProgressRow } from '../../lib/auditProgressApi';
import { requestConfFocus } from '../../lib/confFocus';

const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const md = (d: string | null) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');

// 단계 색 — 한 색(파랑) 밝은 → 진한, 검사기 통과(ordinal, 2026-12-06). 0 = 아직 필드 전(회색).
const STEP_COLOR = ['#e3e1dc', '#84b9f3', '#519ced', '#257de0', '#1b64be', '#0f4a96'];
const STEP_NAME = ['필드 전', ...STEPS];


// 표 묶음 — 머리글을 누르거나 위 「보기」로 숨긴다.
type GroupKey = 'own' | 'field' | 'conf' | 'report' | 'print';
const GROUPS: { key: GroupKey; label: string; cols: string[] }[] = [
  { key: 'own', label: '담당', cols: ['단계', '보고서', '심리', '책임'] },
  { key: 'field', label: '필드 · 조서', cols: ['기말 필드', '일반조서'] },
  { key: 'conf', label: '조회서', cols: ['금융 안내', '금융 진행', '금융기관', '채권 안내', '채권채무', '타처재고', '변호사'] },
  { key: 'report', label: '보고서 발행', cols: ['이사회', '주총', '심리요청', '심리완료', '보고서일', '인쇄', '다트공시', '다트만료', '확인서'] },
  { key: 'print', label: '인쇄', cols: ['부수', '전기', '법인보관'] },
];
const HIDE_KEY = 'jaytax.auditprog.hide';

/**
 * 진행단계 색(사용자 2026-12-17 「진행단계에 따라 색깔을 다르게」) — 조회서 진행 칸들이 같이 쓴다.
 * 회색 해당없음 · 주황 미정 · 노랑 회사에 요청(기다림) · 파랑 옅음→진함(리스트 → 일부 발송 → 모두 발송) · 초록 수령완료.
 */
const TONE: Record<string, { bg: string; fg: string }> = {
  해당없음: { bg: '#f1f0ec', fg: '#8a877f' },
  미정: { bg: '#fdebd3', fg: '#9a5a00' },
  요청: { bg: '#fdf4c4', fg: '#7a5d00' }, 요청완료: { bg: '#fdf4c4', fg: '#7a5d00' },
  리스트수령: { bg: '#e2edfc', fg: '#1b4f8f' },
  발송요청: { bg: '#bcd6f7', fg: '#123f75' }, 전자만발송완료: { bg: '#bcd6f7', fg: '#123f75' }, 실물만발송완료: { bg: '#bcd6f7', fg: '#123f75' },
  모두발송완료: { bg: '#7fb0ec', fg: '#0b2d57' }, 해당: { bg: '#bcd6f7', fg: '#123f75' },
  수령완료: { bg: '#cdeedd', fg: '#14613a' },
};
const tone = (v: string | null | undefined): CSSProperties => {
  const t = v ? TONE[v] : undefined;
  return t ? { background: t.bg, color: t.fg, borderColor: t.bg, fontWeight: 600 } : {};
};

/** 칸 거르기(사용자 2026-12-17 「금융안내의 정우철만」) — 표 머리 셋째 줄. 값 순서가 정해진 칸은 그 순서로 */
type FRow = ProgressRow & { step: number };
const SR = (na: boolean | null) => (na == null ? '미정' : na ? '해당없음' : '해당');
const FILTERS: Record<string, { get: (r: FRow) => string | null; order?: string[] }> = {
  단계: { get: (r) => STEP_NAME[r.step], order: STEP_NAME },
  보고서: { get: (r) => r.rec.reportOwner },
  심리: { get: (r) => r.rec.reviewOwner },
  책임: { get: (r) => r.cpa },
  '금융 안내': { get: (r) => r.rec.bankGuide },
  '금융 진행': { get: (r) => bankStatusOf(r.rec.confBank, r.bank).value, order: CONF_BANK },
  '채권 안내': { get: (r) => r.rec.arGuide },
  채권채무: { get: (r) => r.rec.confAr, order: CONF_AR },
  타처재고: { get: (r) => SR(r.rec.invNa), order: ['미정', '해당없음', '해당'] },
  변호사: { get: (r) => SR(r.rec.lawNa), order: ['미정', '해당없음', '해당'] },
};
const BLANK = '∅';

export default function AuditProgressTab({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const { role, readonly } = useAuth();
  const canWrite = !readonly && (role === 'superuser' || role === 'accountant' || role === 'per_head_accountant');
  const [fy, setFy] = useState(defaultAuditFy());
  const [rows, setRows] = useState<ProgressRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // 구분·담당 거르기 — 주석·DSD 관리 · 일반조서 관리와 같은 묶음(사용자 2026-12-16). 담당 = 책임회계사(계약).
  const [kf, setKf] = useState<KindGroup | null>(null);
  const [cf, setCf] = useState<string | null>(null);
  const [flt, setFlt] = useState<Record<string, string>>({});
  const setF = (col: string, v: string) => setFlt((p) => { const n = { ...p }; if (v) n[col] = v; else delete n[col]; return n; });
  const nFlt = Object.keys(flt).length;
  // 숨긴 묶음(사용자 2026-12-07 「분류를 숨길 수 있게」) — 이 브라우저에 기억
  const [hidden, setHidden] = useState<GroupKey[]>(() => {
    try { const v: unknown = JSON.parse(localStorage.getItem(HIDE_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is GroupKey => GROUPS.some((g) => g.key === x)) : []; } catch { return []; }
  });
  const toggleGroup = (k: GroupKey) => setHidden((p) => {
    const n = p.includes(k) ? p.filter((x) => x !== k) : [...p, k];
    try { localStorage.setItem(HIDE_KEY, JSON.stringify(n)); } catch { /* 기억 못 해도 그만 */ }
    return n;
  });
  const groups = GROUPS.filter((g) => !hidden.includes(g.key));
  const t = today();

  useEffect(() => {
    let off = false;
    setRows(null); setErr(null);
    loadProgress(fy).then((r) => { if (!off) setRows(r); }).catch((e) => { if (!off) setErr(e instanceof Error ? e.message : '불러오지 못했습니다.'); });
    return () => { off = true; };
  }, [fy]);

  const view = useMemo(() => (rows ?? []).map((r) => {
    const field = fieldParts(r.schedule, t);
    return { ...r, field, step: stepOf({ kind: r.kind, rec: r.rec, field, papersClosed: !!r.gwp?.closed3 }), warns: warningsOf(r.kind, r.rec, t) };
  }), [rows, t]);
  // 거르기(구분·담당 칩 + 표 머리 칸 거르기)를 함께 건다. 칩 숫자는 나머지를 건 상태로 센다.
  const passK = (r: { kind: AuditKind }) => !kf || kindGroupOf(r.kind) === kf;
  const passC = (r: { cpa: string | null }) => !cf || cpaGroupOf(r.cpa) === cf;
  const passW = (r: FRow) => Object.entries(flt).every(([col, v]) => {
    const got = FILTERS[col]?.get(r) ?? null;
    return v === BLANK ? !got : got === v;
  });
  /** 칸마다 고를 값 — 그 칸을 뺀 나머지 거르기를 건 상태에서 나오는 값 */
  const fOptions = (col: string): string[] => {
    const f = FILTERS[col];
    const vals = new Set<string>();
    for (const r of view) {
      if (!passK(r) || !passC(r)) continue;
      if (!Object.entries(flt).every(([c, v]) => c === col || (v === BLANK ? !FILTERS[c].get(r) : FILTERS[c].get(r) === v))) continue;
      vals.add(f.get(r) || BLANK);
    }
    const ord = f.order;
    return [...vals].sort((a, b) => (a === BLANK ? 1 : b === BLANK ? -1 : ord ? ord.indexOf(a) - ord.indexOf(b) : a.localeCompare(b, 'ko')));
  };
  const shown = view.filter((r) => passK(r) && passC(r) && passW(r));
  const kindCounts = new Map<KindGroup, number>();
  const cpaCounts = new Map<string, number>();
  for (const r of view) {
    if (passC(r) && passW(r)) { const g = kindGroupOf(r.kind); kindCounts.set(g, (kindCounts.get(g) ?? 0) + 1); }
    if (passK(r) && passW(r)) { const g = cpaGroupOf(r.cpa); cpaCounts.set(g, (cpaCounts.get(g) ?? 0) + 1); }
  }
  // 고르기 후보 — 감사팀 회계사(늘 보임) + 이 해에 이미 적힌 이름. 「법인(지정)」은 책임회계사 표기라 뺀다.
  const pickPeople = useMemo(() => {
    const seen = view.flatMap((r) => [r.rec.reportOwner, r.rec.bankGuide, r.rec.arGuide, r.cpa]).filter((x): x is string => !!x && !x.startsWith('법인'));
    return [...new Set([...AUDIT_PEOPLE, ...seen])];
  }, [view]);
  const pickReview = useMemo(() => [...new Set([...REVIEWERS, ...pickPeople, ...view.map((r) => r.rec.reviewOwner).filter((x): x is string => !!x)])], [view, pickPeople]);
  /** 금융기관 칸 — 📊 조회현황으로 그 해 · 그 회사를 걸러서 */
  const openBank = (r: ProgressRow) => {
    if (!onNavigate) return;
    requestConfFocus({ year: fy, company: r.bank?.company || r.company });
    onNavigate('conf-status');
  };

  async function save(r: ProgressRow, patch: Partial<ProgressRec>) {
    setErr(null);
    setRows((p) => p?.map((x) => (x.entityId === r.entityId ? { ...x, rec: { ...x.rec, ...patch }, saved: true } : x)) ?? null);
    try {
      // 처음 적는 줄은 처음 값(임의·PAPER 의 다트공시 n/a, 작년에서 이어받은 담당·전기 부수)도 함께 남긴다.
      await saveProgress(fy, r.entityId, r.saved ? patch : { na: r.rec.na, reportOwner: r.rec.reportOwner, reviewOwner: r.rec.reviewOwner, bankGuide: r.rec.bankGuide, arGuide: r.rec.arGuide, priorCopies: r.rec.priorCopies, ...patch });
    } catch (e) {
      // 못 남겼으면 화면도 되돌린다(남은 것처럼 보이지 않게).
      setRows((p) => p?.map((x) => (x.entityId === r.entityId ? { ...x, rec: r.rec, saved: r.saved } : x)) ?? null);
      setErr(`${r.company} — 저장하지 못했습니다: ${e instanceof Error ? e.message : ''}`);
    }
  }

  if (!rows && !err) return <Loading title="📊 감사 진행 현황" />;
  const done = shown.filter((r) => r.step === 5).length;

  return (
    <div className="card">
      <div className="chdr" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span>📊 감사 진행 현황</span>
        <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>— 필드 → 조서 마감 → 심리요청 → 심리완료 → 발행(인쇄·다트공시). 감사 대상 연도 FY{fy}</span>
      </div>
      {err && <div className="alert-w">{err}</div>}
      <div className="sbar" style={{ flexWrap: 'wrap' }}>
        <Pills value={fy} onChange={setFy} items={[defaultAuditFy() - 1, defaultAuditFy(), defaultAuditFy() + 1].map((y) => [y, `FY${y}`])} />
        {nFlt > 0 && (
          <button type="button" className="btn btn-sm" onClick={() => setFlt({})} title={Object.entries(flt).map(([c, v]) => `${c} = ${v === BLANK ? '(빈칸)' : v}`).join('\n')}>
            칸 거르기 {nFlt}개 해제 ✕
          </button>
        )}
        <span style={{ fontSize: 'var(--fs-2)', color: 'var(--navy)', fontWeight: 700 }}>발행 완료 {done} / {shown.length}</span>
        <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }} title="표의 묶음을 켜고 끕니다 — 표 머리글을 눌러도 숨겨집니다">
          보기
          {GROUPS.map((g) => {
            const on = !hidden.includes(g.key);
            return <button key={g.key} type="button" onClick={() => toggleGroup(g.key)} style={{
              cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--fs-1)', padding: '1px 9px', borderRadius: 999,
              border: `1px solid ${on ? 'var(--navy)' : 'var(--line)'}`, background: on ? 'var(--navy)' : '#fff', color: on ? '#fff' : 'var(--ink-3)',
            }}>{g.label}</button>;
          })}
        </span>
      </div>

      <div style={{ padding: '2px 4px 6px' }}>
        <KindCpaChips kind={kf} cpa={cf} kindCounts={kindCounts} cpaCounts={cpaCounts} onKind={setKf} onCpa={setCf} />
      </div>

      {shown.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, padding: '4px 4px 12px' }}>
          <StepChart title="보고서담당별" data={countBy(shown, (r) => r.rec.reportOwner ?? '', (r) => r.step)} />
          <StepChart title="책임회계사별(회사담당)" data={countBy(shown, (r) => r.cpa ?? '', (r) => r.step)} />
        </div>
      )}

      {!shown.length ? (
        <div style={{ padding: 16, color: 'var(--ink-3)' }}>FY{fy} 감사 회사가 없습니다 — 매출계약(회계감사)이나 이 화면에 적은 줄이 있으면 나옵니다.</div>
      ) : (
        <div className="tbl-wide" style={{ maxHeight: '70vh', overflow: 'auto' }}>
          <table className="tbl" style={{ fontSize: 'var(--fs-1)', whiteSpace: 'nowrap' }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>
              <tr style={{ background: 'var(--surface-2)' }}>
                <th rowSpan={3} style={{ ...STICKY, background: 'var(--surface-2)', zIndex: 3, ...FRAME }}>회사</th>
                {groups.map((g) => (
                  <th key={g.key} colSpan={g.cols.length} style={{ ...GH, ...FRAME, cursor: 'pointer' }} onClick={() => toggleGroup(g.key)} title="눌러서 이 묶음 숨기기 — 위 「보기」에서 다시 켭니다">
                    {g.label} <span style={{ color: 'var(--ink-4)' }}>✕</span>
                  </th>
                ))}
              </tr>
              <tr style={{ background: 'var(--surface-2)' }}>
                {groups.flatMap((g) => g.cols.map((h, i) => <th key={`${g.key}-${h}`} style={{ ...SUBH, ...(i === 0 ? GL : null) }}>{h}</th>))}
              </tr>
              <tr style={{ background: 'var(--surface-2)' }}>
                {groups.flatMap((g) => g.cols.map((h, i) => (
                  <th key={`f-${g.key}-${h}`} style={{ ...SUBH, paddingTop: 0, ...(i === 0 ? GL : null) }}>
                    {FILTERS[h] && (
                      <select value={flt[h] ?? ''} onChange={(e) => setF(h, e.target.value)} title={`${h} 거르기`}
                        style={{ ...SEL, height: 20, fontSize: 'var(--fs-0)', fontWeight: 400, maxWidth: 96,
                          ...(flt[h] ? { background: 'var(--navy)', color: '#fff', borderColor: 'var(--navy)' } : { color: 'var(--ink-3)' }) }}>
                        <option value="">▾ 전체</option>
                        {fOptions(h).map((v) => <option key={v} value={v}>{v === BLANK ? '(빈칸)' : v}</option>)}
                      </select>
                    )}
                  </th>
                )))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const rc = r.rec;
                const w = (k: string) => r.warns.find((x) => x.key === k);
                const dart = dartApplies(r.kind, rc.na);
                const rd = reviewDue(r.kind, rc.agmDate);
                const ro = !canWrite;
                const set = (patch: Partial<ProgressRec>) => void save(r, patch);
                const toggleNa = (k: string) => set({ na: rc.na.includes(k) ? rc.na.filter((x) => x !== k) : [...rc.na, k] });
                // 기말 필드만 보인다(사용자 2026-12-07). 단계 계산은 중간·재고까지 그대로 본다.
                const fin = r.field.find((f) => f.key === '기말');
                const cells: Record<GroupKey, ReactNode[]> = {
                  own: [
                    <><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: STEP_COLOR[r.step], marginRight: 5 }} />{STEP_NAME[r.step]}</>,
                    <PickIn value={rc.reportOwner} options={pickPeople} ro={ro} onSave={(v) => set({ reportOwner: v })} />,
                    <PickIn value={rc.reviewOwner} options={pickReview} w={80} ro={ro} onSave={(v) => set({ reviewOwner: v })} />,
                    r.cpa ?? <span style={{ color: 'var(--ink-4)' }}>—</span>,
                  ],
                  field: [
                    fin ? <span title={`기말 ${fin.from} ~ ${fin.to}`} style={{ color: fin.done ? 'var(--good)' : fin.started ? 'var(--navy)' : 'var(--ink-2)', fontWeight: fin.done ? 700 : 400 }}>
                      {fin.done ? '✓ ' : ''}{md(fin.from)}{fin.to !== fin.from ? `~${md(fin.to)}` : ''}</span>
                      : <span style={{ color: 'var(--ink-4)' }}>—</span>,
                    gwpText(r),
                  ],
                  conf: [
                    <PickIn value={rc.bankGuide} options={pickPeople} ro={ro} onSave={(v) => set({ bankGuide: v })} title="금융기관조회서 안내담당" />,
                    <BankStatusIn manual={rc.confBank} tally={r.bank} ro={ro} onSave={(v) => set({ confBank: v })} />,
                    <button type="button" onClick={() => openBank(r)} disabled={!onNavigate}
                      title={`${r.bank ? `조회처 ${r.bank.total} · 발송 ${r.bank.sent} · 회수 ${r.bank.recv}\n` : ''}눌러서 📊 조회현황(조회서 발송관리)에서 보기`}
                      style={{ border: 0, background: 'none', padding: 0, font: 'inherit', cursor: onNavigate ? 'pointer' : 'default', textDecoration: onNavigate ? 'underline dotted' : undefined, textUnderlineOffset: 3,
                        color: r.bank ? (r.bank.total && r.bank.recv === r.bank.total ? 'var(--good)' : 'var(--navy)') : 'var(--ink-4)' }}>
                      {r.bank ? `${r.bank.recv}/${r.bank.total}` : '없음'} ↗
                    </button>,
                    <PickIn value={rc.arGuide} options={pickPeople} ro={ro} onSave={(v) => set({ arGuide: v })} title="채권채무조회서 안내담당" />,
                    <select value={rc.confAr ?? ''} disabled={ro} onChange={(e) => set({ confAr: (e.target.value || null) as ProgressRec['confAr'] })} style={{ ...SEL, ...tone(rc.confAr) }}>
                      <option value="">—</option>{CONF_AR.map((c) => <option key={c}>{c}</option>)}
                    </select>,
                    <SentRecv na={rc.invNa} sent={rc.invSent} recv={rc.invRecv} ro={ro} bad={!!w('inv')} onSave={(p) => set({ invNa: p.na, invSent: p.sent, invRecv: p.recv })} />,
                    <SentRecv na={rc.lawNa} sent={rc.lawSent} recv={rc.lawRecv} ro={ro} bad={!!w('law')} onSave={(p) => set({ lawNa: p.na, lawSent: p.sent, lawRecv: p.recv })} />,
                  ],
                  report: [
                    <DateIn value={rc.boardDate} ro={ro} na={rc.na.includes('board')} onNa={() => toggleNa('board')} onSave={(v) => set({ boardDate: v })} />,
                    <DateIn value={rc.agmDate} ro={ro} onSave={(v) => set({ agmDate: v })} />,
                    <DateIn value={rc.reviewReq} ro={ro} onSave={(v) => set({ reviewReq: v })} bad={w('reviewReq')?.text} hint={rd ? `기한 ${md(rd)}` : undefined} />,
                    <DateIn value={rc.reviewDone} ro={ro} onSave={(v) => set({ reviewDone: v })} />,
                    <DateIn value={rc.reportDate} ro={ro} onSave={(v) => set({ reportDate: v })} placeholder={reportDateOf(rc)} />,
                    <DateIn value={rc.printedOn} ro={ro} onSave={(v) => set({ printedOn: v })} />,
                    usesLobby(r.kind)
                      ? <DateIn value={rc.dartOn} ro={ro} na={!dart} onNa={() => toggleNa('dart')} onSave={(v) => set({ dartOn: v })} bad={w('dartOn')?.text} />
                      : <span style={{ color: 'var(--ink-4)' }}>n/a</span>,
                    <span style={{ color: 'var(--ink-3)' }}>{dart ? md(dartDue(rc.agmDate)) : 'n/a'}</span>,
                    <select value={rc.repLetter ?? ''} disabled={ro} onChange={(e) => set({ repLetter: (e.target.value || null) as ProgressRec['repLetter'] })} style={{ ...SEL, color: rc.repLetter === '수령완료' ? 'var(--good)' : undefined }}>
                      <option value="">—</option><option>발송</option><option>수령완료</option>
                    </select>,
                  ],
                  print: [
                    <NumIn value={rc.printCopies} ro={ro} onSave={(v) => set({ printCopies: v })} title="회사 필요 부수 + 법인보관용 1부" />,
                    <NumIn value={rc.priorCopies} ro={ro} onSave={(v) => set({ priorCopies: v })} title="전기 보고서 부수" />,
                    <div style={{ textAlign: 'center' }}><input type="checkbox" checked={rc.firmCopy} disabled={ro} onChange={(e) => set({ firmCopy: e.target.checked })} title="회계법인 보관용 1부 포함" /></div>,
                  ],
                };
                return (
                  <tr key={r.entityId} style={{ background: r.step === 5 ? 'var(--good-bg)' : undefined }}>
                    <td style={{ ...STICKY, ...TD, background: r.step === 5 ? 'var(--good-bg)' : '#fff' }}>
                      <b style={{ color: 'var(--navy)' }}>{r.company}</b>
                      <span style={{ marginLeft: 5, fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}>{kindLabel(r.kind)}</span>
                      {!r.hasContract && fy >= defaultAuditFy() && <span style={{ marginLeft: 5, fontSize: 'var(--fs-0)', color: 'var(--ink-4)' }} title="이 해 회계감사 계약이 없는 회사(이 화면에 적은 줄로만 보임)">계약 없음</span>}
                      {r.warns.length > 0 && <span style={{ marginLeft: 5, color: 'var(--bad)', fontWeight: 700 }} title={r.warns.map((x) => x.text).join('\n')}>⚠ {r.warns.length}</span>}
                    </td>
                    {groups.flatMap((g) => cells[g.key].map((c, i) => <td key={`${g.key}-${i}`} style={i === 0 ? { ...TD, ...GL } : TD}>{c}</td>))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)', marginTop: 8, lineHeight: 1.7 }}>
        구분은 📅 기말감사일정, 필드 날짜도 기말감사일정에서 가져오며 마지막 날이 지나면 ✓ 입니다. 금융 진행은 고르면 그대로 남지만 조회서 메뉴가 더 나아가 있으면 그쪽을 따릅니다(<i>자동</i> 표시) — 조회서 「등록완료」 = 리스트수령, 그다음은 발송·회수 기록(전자조회 / 우편·FAX 를 나눠 셈). 「작성중」 초안만 있으면 고른 값 그대로입니다. 금융기관은 조회서 메뉴의 회수 현황(누르면 📊 조회현황으로), 안내담당은 회사에 조회서를 안내하는 사람, 타처재고·변호사는 처음엔 <b>미정</b>, 일반조서는 📘 일반조서 관리의 확정·마감입니다.
        <br />점검: 외감·상장은 <b>심리요청 ≤ 주총 − 7일</b>, <b>다트공시 ≤ 주총 + 14일</b>(다트만료). 임의·PAPER 는 다트공시가 없습니다. 보고서일을 비우면 심리완료일로 봅니다(흐린 글자).
        인쇄 부수는 회사 필요 부수에 법인보관용 1부를 더한 수입니다.
      </div>
    </div>
  );
}

function gwpText(r: ProgressRow & { kind: AuditKind }): ReactNode {
  if (!r.gwp) return <span style={{ color: 'var(--ink-4)' }}>작업 건 없음</span>;
  const top = Math.max(0, ...r.gwp.confirmed);
  const close = usesLobby(r.kind) ? 'Lobby' : 'IBCENTER';
  if (r.gwp.closed3) return <span style={{ color: 'var(--good)', fontWeight: 700 }}>✓ 3차 · {close} 마감</span>;
  return <span title={`3차 확정 뒤 ${close} ${usesLobby(r.kind) ? '올림' : '첨부'}로 마감`}>{top ? `${top}차 확정` : '확정 전'}</span>;
}

// ── 그래프 ────────────────────────────────────────────
function StepChart({ title, data }: { title: string; data: [string, number[]][] }) {
  // HTML 막대 — 화면 폭에 따라 글자가 커지지 않게(전에는 SVG 를 늘려 이름이 표 글자보다 훨씬 컸다, 2026-12-07).
  const max = Math.max(1, ...data.map(([, c]) => c.reduce((s, v) => s + v, 0)));
  return (
    <div>
      <div style={{ fontWeight: 700, fontSize: 'var(--fs-2)', marginBottom: 4 }}>{title}</div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 'var(--fs-0)', color: 'var(--ink-2)', marginBottom: 6 }}>
        {STEP_NAME.map((n, i) => <span key={n}><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: STEP_COLOR[i], marginRight: 4 }} />{n}</span>)}
      </div>
      <div role="img" aria-label={`${title} 단계별 회사 수`} style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 8, rowGap: 4, alignItems: 'center', fontSize: 'var(--fs-1)' }}>
        {data.map(([name, c]) => {
          const total = c.reduce((s, v) => s + v, 0);
          return (
            <Fragment key={name}>
              <span style={{ textAlign: 'right', color: 'var(--ink-2)' }}>{name}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ display: 'flex', width: `${(80 * total) / max}%`, height: 16, gap: 1 }}>
                  {c.map((v, k) => v ? (
                    <span key={k} title={`${name} · ${STEP_NAME[k]} ${v}곳`} style={{
                      flex: v, background: STEP_COLOR[k], borderRadius: 3, color: k >= 3 ? '#fff' : '#1a1a1a',
                      fontSize: 'var(--fs-0)', lineHeight: '16px', textAlign: 'center', overflow: 'hidden', minWidth: 2,
                    }}>{v}</span>
                  ) : null)}
                </span>
                <span style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}>{c[5]}/{total}</span>
              </span>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

// ── 칸 ───────────────────────────────────────────────
const STICKY: CSSProperties = { position: 'sticky', left: 0, zIndex: 1, minWidth: 150 };
const GH: CSSProperties = { textAlign: 'center', fontSize: 'var(--fs-1)', fontWeight: 700, color: 'var(--navy)' };
/** 묶음 제목 테두리(사용자 2026-12-07) */
const FRAME: CSSProperties = { border: '1px solid var(--ink-4)' };
/** 묶음 첫 칸 — 왼쪽 줄로 묶음을 가른다 */
const GL: CSSProperties = { borderLeft: '1px solid var(--ink-4)' };
const SUBH: CSSProperties = { fontSize: 'var(--fs-0)', padding: '3px 5px' };
/** 칸 여백을 줄여 표 폭을 줄인다 */
const TD: CSSProperties = { padding: '4px 5px' };
const SEL: CSSProperties = { width: 'auto', fontSize: 'var(--fs-1)', padding: '1px 2px', height: 24 };

/** 금융기관조회서 진행상태 — 고른 값과 조회서 메뉴 값 중 앞선 쪽. 메뉴에서 온 값이면 빈 선택지에 「· 자동」으로 보인다 */
function BankStatusIn({ manual, tally, ro, onSave }: { manual: ConfBank | null; tally: ProgressRow['bank']; ro: boolean; onSave: (v: ConfBank | null) => void }) {
  const { value, auto } = bankStatusOf(manual, tally);
  const tip = tally && tally.total
    ? `조회서 메뉴(${tally.listDone ? '등록완료' : '작성중'}): 전자 ${tally.elecSent}/${tally.elec} 발송 · 우편·FAX ${tally.paperSent}/${tally.paper} 발송 · 회수 ${tally.recv}/${tally.total}`
      + (auto ? `\n메뉴 값을 따릅니다${manual ? ` (고른 값 「${manual}」보다 앞섬)` : ''}` : '')
    : '조회서 메뉴에 아직 조회처가 없습니다 — 해당없음 · 요청완료는 여기서 고릅니다';
  return (
    <select value={auto ? '' : manual ?? ''} disabled={ro} title={tip} onChange={(e) => onSave((e.target.value || null) as ConfBank | null)}
      style={{ ...SEL, ...tone(value), fontStyle: auto ? 'italic' : undefined }}>
      <option value="">{auto && value ? `${value} · 자동` : '—'}</option>
      {CONF_BANK.map((c) => <option key={c}>{c}</option>)}
    </select>
  );
}
const INP: CSSProperties = { fontSize: 'var(--fs-1)', padding: '1px 4px', height: 24 };

function Pills<T extends string | number>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <span style={{ display: 'inline-flex', border: '1px solid var(--navy)', borderRadius: 999, overflow: 'hidden' }}>
      {items.map(([v, t]) => (
        <button key={String(v)} onClick={() => onChange(v)} style={{
          cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--fs-1)', border: 0, padding: '2px 11px',
          background: value === v ? 'var(--navy)' : '#fff', color: value === v ? '#fff' : 'var(--ink-2)', fontWeight: value === v ? 700 : 400,
        }}>{t}</button>
      ))}
    </span>
  );
}

/**
 * 담당 고르기 — 후보 목록에서 고르고, 목록에 없으면 「직접 입력…」으로 적는다.
 * (전에는 datalist 입력칸이라 이미 적힌 이름으로 후보가 걸러져 다른 사람을 고를 수 없었다 — 사용자 2026-12-07)
 */
const TYPE_OWN = '__own__';
function PickIn({ value, options, onSave, ro, title, w = 64 }: { value: string | null; options: string[]; onSave: (v: string | null) => void; ro: boolean; title?: string; w?: number }) {
  const [typing, setTyping] = useState(false);
  const [v, setV] = useState('');
  if (ro) return <span title={title}>{value ?? ''}</span>;
  if (typing) {
    const done = () => { setTyping(false); const n = v.trim() || null; if (n !== value) onSave(n); };
    return <input autoFocus value={v} title={title} onChange={(e) => setV(e.target.value)} style={{ ...INP, width: 74 }}
      onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setTyping(false); }} />;
  }
  const opts = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <select value={value ?? ''} title={title} style={{ ...SEL, width: w, color: value ? undefined : 'var(--ink-4)' }}
      onChange={(e) => {
        const n = e.target.value;
        if (n === TYPE_OWN) { setV(value ?? ''); setTyping(true); return; }
        if ((n || null) !== value) onSave(n || null);
      }}>
      <option value="">—</option>
      {opts.map((o) => <option key={o} value={o}>{o}</option>)}
      <option value={TYPE_OWN}>직접 입력…</option>
    </select>
  );
}

/** 수 칸 */
function NumIn({ value, onSave, ro, title }: { value: number | null; onSave: (v: number | null) => void; ro: boolean; title?: string }) {
  const [v, setV] = useState(value == null ? '' : String(value));
  useEffect(() => setV(value == null ? '' : String(value)), [value]);
  if (ro) return <span title={title}>{value ?? ''}</span>;
  return <input value={v} inputMode="numeric" title={title} onChange={(e) => setV(e.target.value.replace(/[^\d]/g, ''))} style={{ ...INP, width: 36, textAlign: 'right' }}
    onBlur={() => { const n = v === '' ? null : Number(v); if (n !== value) onSave(n); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}

/**
 * 날짜 칸 — 평소엔 「3/25」 글자만(표 폭을 줄이려고, 사용자 2026-12-07 「오른쪽으로 스크롤을 많이 해야」).
 * 누르면 앱 공통 DateParts(연 → 월 → 일)가 열리고, 날짜가 다 차면 저장하고 닫힌다. 지우기 · n/a 는 열었을 때.
 * na 를 주면 「n/a」로 해당없음. placeholder = 비었을 때 대신 보는 값(보고서일 ← 심리완료일).
 */
function DateIn({ value, onSave, ro, na, onNa, bad, hint, placeholder }: {
  value: string | null; onSave: (v: string | null) => void; ro: boolean;
  na?: boolean; onNa?: () => void; bad?: string; hint?: string; placeholder?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (open) box.current?.querySelector('input')?.focus(); }, [open]);
  const small: CSSProperties = { padding: '0 5px', marginLeft: 3, fontSize: 'var(--fs-0)' };
  const tip = bad ?? hint ?? (!value && placeholder ? `비우면 ${placeholder}` : value ?? undefined);

  if (open && !ro) {
    return (
      <span ref={box} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
        {na ? <span style={{ color: 'var(--ink-4)' }}>n/a</span>
          : <DateParts value={value ?? ''} onChange={(v) => { if (v && v !== value) { onSave(v); setOpen(false); } }} style={{ fontSize: 'var(--fs-1)' }} />}
        {!na && value && <button type="button" className="btn-sm" title="날짜 지우기" onClick={() => { onSave(null); setOpen(false); }} style={small}>×</button>}
        {onNa && <button type="button" className="btn-sm" onClick={() => { onNa(); setOpen(false); }} title={na ? '해당없음 풀기' : '해당없음으로'} style={small}>{na ? '되살리기' : 'n/a'}</button>}
      </span>
    );
  }
  const text = na ? 'n/a' : value ? md(value) : (hint ?? (placeholder ? `= ${md(placeholder)}` : ''));
  const faint = na || !value;
  return (
    <span title={tip} role={ro ? undefined : 'button'} tabIndex={ro ? undefined : 0}
      onClick={() => { if (!ro) setOpen(true); }} onKeyDown={(e) => { if (!ro && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpen(true); } }}
      style={{
        display: 'inline-block', minWidth: 40, padding: '1px 4px', borderRadius: 4, cursor: ro ? undefined : 'pointer',
        border: ro ? undefined : `1px ${faint ? 'dashed' : 'solid'} ${bad ? 'var(--bad)' : 'var(--line)'}`,
        color: bad ? 'var(--bad)' : faint ? 'var(--ink-4)' : undefined, fontSize: faint ? 'var(--fs-0)' : undefined,
      }}>
      {text || (ro ? '' : '+')}
    </span>
  );
}

/** 타처재고 · 변호사 — 처음은 미정(null). 고르기: 미정 · 해당없음 · 해당, 해당이면 보낸·받은 곳 수 */
function SentRecv({ na, sent, recv, ro, bad, onSave }: {
  na: boolean | null; sent: number | null; recv: number | null; ro: boolean; bad: boolean;
  onSave: (p: { na: boolean | null; sent: number | null; recv: number | null }) => void;
}) {
  const label = na == null ? '미정' : na ? '해당없음' : '해당';
  if (ro) return <span style={{ ...tone(na === false && sent != null && sent > 0 && (recv ?? 0) >= sent ? '수령완료' : label), padding: '1px 5px', borderRadius: 4, ...(bad ? { color: 'var(--bad)' } : null) }}>{na === false ? (sent == null ? '해당' : `${sent}→${recv ?? 0}`) : label}</span>;
  return (
    <span style={{ display: 'inline-flex', gap: 3, alignItems: 'center', color: bad ? 'var(--bad)' : undefined }}>
      <select value={label} style={{ ...SEL, ...tone(na === false && sent != null && sent > 0 && (recv ?? 0) >= sent ? '수령완료' : label) }}
        title="미정 — 아직 정하지 않음"
        onChange={(e) => {
          const v = e.target.value;
          if (v === '미정') onSave({ na: null, sent: null, recv: null });
          else if (v === '해당없음') onSave({ na: true, sent: null, recv: null });
          else onSave({ na: false, sent, recv });
        }}>
        <option>미정</option><option>해당없음</option><option>해당</option>
      </select>
      {na === false && <>
        <NumIn value={sent} ro={false} onSave={(v) => onSave({ na, sent: v, recv })} title="보낸 곳" />→
        <NumIn value={recv} ro={false} onSave={(v) => onSave({ na, sent, recv: v })} title="받은 곳" />
      </>}
    </span>
  );
}
