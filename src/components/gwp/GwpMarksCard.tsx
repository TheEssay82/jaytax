// 다른 회사 엑셀 조서에서 체크 표시·덧붙인 글 가져오기(사용자 2026-12-01, gwpBorrowMarks).
// 다른 회사 판을 골라 후보를 보고, 고른 칸만 넣어 새 판(작업중)을 만든다. 넣은 칸은 노랑.
// 「📅 계획단계 맞추기」 — 2110-1 TPE·kick-off·2110-2·2120B 의 날짜·연도·팀·숫자를 올해 것으로(gwpPlanRefresh, 2026-12-04).
// 고친 시트는 탭을 노랑으로(사용자 2026-12-04 「시트색깔은 수정이 되면 노란색」).
// 맨 앞 출처는 「JAYTAX 조서 규칙」 — 회사 대신 조서 규칙(gwp_paper_rule)의 고정 문구(ERP·조서번호 연결·해당없음)를 후보로 낸다(2026-12-02).
import { useEffect, useMemo, useState } from 'react';
import { strFromU8, strToU8, unzipSync } from 'fflate';
import { addBook, bookSources, fileBytes, listPaperRules, type BookSource, type GwpBook } from '../../lib/gwpApi';
import { phraseCandidates, isFirstYear } from '../../lib/gwpRules';
import { borrowMarks, type MarkCandidate } from '../../lib/gwpBorrowMarks';
import { readWorkbook } from '../../lib/xlsxRead';
import { buildCatalog } from '../../lib/gwpCatalog';
import { unzip, zip, sheetEntries, forceRecalc } from '../../lib/xlsxTransplant';
import { setCells } from '../../lib/xlsxCells';
import { highlightCells, dateFormatCells, setTabColor, tabColorOf, TAB } from '../../lib/xlsxMark';
import { planRefresh, reportDateFromDsd } from '../../lib/gwpPlanRefresh';
import { versionedName } from '../../lib/gwpStamp';
import { listPapers, listFiles, latestFile, updateFileMeta, type EngFile } from '../../lib/gwpStageApi';
import type { SheetData } from '../../lib/xlsxRead';

const SECTIONS = [
  { key: '1', label: '1000 감사계약' }, { key: '2', label: '2000 위험평가' },
  { key: '3', label: '3000 위험대응' }, { key: '8', label: '8000 감사종결' },
];
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const RULES = '__rules__';
const PLAN = '__plan__';

export default function GwpMarksCard({ engagementId, latest, basis, fy, partner, stage, canWrite, onBooks, setMsg, setErr }: {
  engagementId: string;
  /** 조서 양식 기준(gwp_year) — 규칙을 고른다 */ basis: string | null;
  fy: number;
  /** 당기 업무수행이사(gwp_year.partner) — TPE 토의참여자 */ partner: string | null;
  /** 어느 단계 화면에 놓였나 — 기본 출처·묶음을 그 단계에 맞춘다(1차 = 계획단계 맞추기 · 1000·2000) */ stage?: 1 | 2 | 3;
  latest: GwpBook;
  canWrite: boolean;
  onBooks: () => Promise<void>;
  setMsg: (s: string) => void;
  setErr: (s: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [sources, setSources] = useState<BookSource[] | null>(null);
  const [pick, setPick] = useState('');
  const [secs, setSecs] = useState<Set<string>>(new Set(stage === 2 ? ['3'] : stage === 3 ? ['3', '8'] : ['1', '2']));
  const [cands, setCands] = useState<MarkCandidate[] | null>(null);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState('');
  // 계획단계 — 읽은 판·값을 들고 있다가 전기 감사보고서일을 고치면 후보를 다시 낸다(사용자 2026-12-04 「확인해서 수정반영」).
  const [plan, setPlan] = useState<{ sheets: SheetData[]; ctx: Parameters<typeof planRefresh>[1]; dsd: EngFile | null; readDate: string | null; saved: boolean } | null>(null);
  const [reportDate, setReportDate] = useState('');

  useEffect(() => {
    if (!open || sources) return;
    void bookSources(engagementId).then((s) => { setSources(s); setPick(stage === 1 || stage === 2 ? PLAN : RULES); }).catch((e) => setErr(e instanceof Error ? e.message : '다른 회사 판을 읽지 못했습니다.'));
  }, [open, sources, engagementId, setErr, stage]);

  const byRules = pick === RULES;
  const byPlan = pick === PLAN;
  // 2110-2 는 기말감사 시작 전(2차)에 쓴다(사용자 2026-12-05) — 1차 화면은 나머지, 2차 화면은 2110-2 만.
  const planWant = (c: string) => (stage === 2 ? c === '2110-2' : stage === 1 ? c !== '2110-2' : true);
  const src = sources?.find((s) => s.engagementId === pick) ?? null;
  const srcLabel = byPlan ? '계획단계 맞추기' : byRules ? 'JAYTAX 조서 규칙(고정 문구)' : src ? `${src.entity} FY${src.fy} v${src.book.version}` : '';
  const key = (c: MarkCandidate) => `${c.sheet}!${c.ref}`;

  async function find() {
    if (!src && !byRules && !byPlan) return;
    setBusy('find'); setCands(null);
    try {
      const want = (c: string) => secs.has(c[0]);
      let r: MarkCandidate[];
      if (byPlan) {
        const [mine, papers, files] = await Promise.all([fileBytes(latest.storagePath), listPapers(engagementId), listFiles(engagementId)]);
        const sheets = readWorkbook(mine);
        const d2110 = papers.get('2110')?.data as { schedule?: { label: string; value: string }[] } | undefined;
        const d2120 = papers.get('2120A')?.data as { rows?: NonNullable<Parameters<typeof planRefresh>[1]['fsRows']> } | undefined;
        const dsd = latestFile(files, '전기DSD', fy);
        // 전기 감사보고서일 — 사람이 확인해 둔 값(전기DSD meta.reportDate)이 먼저, 없으면 본문에서 읽는다.
        let readDate: string | null = null;
        if (dsd) {
          const body = unzipSync(await fileBytes(dsd.storagePath))['contents.xml'];
          if (body) readDate = reportDateFromDsd(strFromU8(body), fy - 1);
        }
        const saved = typeof dsd?.meta.reportDate === 'string' ? dsd.meta.reportDate : null;
        const date = saved ?? readDate ?? '';
        const ctx = {
          fy, partner, firstYear: isFirstYear(sheets),
          schedule: Object.fromEntries((d2110?.schedule ?? []).map((x) => [x.label, x.value])),
          priorReportDate: date || null, fsRows: d2120?.rows,
        };
        setPlan({ sheets, ctx, dsd, readDate: saved ?? readDate, saved: !!saved });
        setReportDate(date);
        r = planRefresh(sheets, ctx, planWant);
        if (!d2110?.schedule?.length) setMsg('2110 웹 조서의 감사일정이 비어 있어 날짜 후보가 없습니다 — 2110 을 먼저 채우세요.');
      } else if (byRules) {
        const [mine, rules] = await Promise.all([fileBytes(latest.storagePath), listPaperRules()]);
        const sheets = readWorkbook(mine);
        r = phraseCandidates(sheets, rules, { basis, fy, firstYear: isFirstYear(sheets), want });
      } else {
        const [mine, theirs] = await Promise.all([fileBytes(latest.storagePath), fileBytes(src!.book.storagePath)]);
        r = borrowMarks(readWorkbook(mine), readWorkbook(theirs), { sourceEntity: src!.entity, want });
      }
      setCands(r);
      setOn(new Set(r.filter((c) => !c.warn).map(key)));
    } catch (e) { setErr(e instanceof Error ? e.message : '후보를 찾지 못했습니다.'); } finally { setBusy(''); }
  }

  function changeReportDate(v: string) {
    setReportDate(v);
    if (!plan || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
    const r = planRefresh(plan.sheets, { ...plan.ctx, priorReportDate: v }, planWant);
    setCands(r);
    setOn((p) => new Set([...p, ...r.filter((c) => c.ref && /감사보고서일/.test(c.what[0])).map(key)]));
  }

  async function apply() {
    if ((!src && !byRules && !byPlan) || !cands) return;
    const chosen = cands.filter((c) => on.has(key(c)));
    if (!chosen.length) return;
    setBusy('apply');
    try {
      const files = unzip(await fileBytes(latest.storagePath));
      const by = new Map<string, MarkCandidate[]>();
      for (const c of chosen) by.set(c.sheet, [...(by.get(c.sheet) ?? []), c]);
      for (const [sheet, list] of by) {
        const e = sheetEntries(files).find((x) => x.name === sheet);
        if (!e) continue;
        let xml = setCells(strFromU8(files[e.part]), list.map((c) => (c.num != null ? { ref: c.ref, num: c.num } : c.to === '' ? { ref: c.ref, clear: true as const } : { ref: c.ref, text: c.to })));
        if (tabColorOf(xml) !== TAB.yellow) xml = setTabColor(xml, TAB.yellow);   // 고친 시트 = 노랑 탭
        files[e.part] = strToU8(xml);
        highlightCells(files, e.part, list.filter((c) => c.to !== '').map((c) => c.ref));
        const dates = list.filter((c) => c.date).map((c) => c.ref);
        if (dates.length) dateFormatCells(files, e.part, dates);
      }
      // 고친 전기 감사보고서일은 전기 DSD 에 적어 둔다 — 다음에 열면 그 날짜로
      if (byPlan && plan?.dsd && reportDate && reportDate !== plan.readDate) {
        await updateFileMeta(plan.dsd.id, { ...plan.dsd.meta, reportDate });
      }
      forceRecalc(files);                                            // 지운 예시 금액 → 합계 줄도 열 때 다시 계산
      const bytes = zip(files);
      const book = await addBook(latest.engagementId, '작업중', { name: latest.fileName, bytes }, buildCatalog(readWorkbook(bytes)),
        `${byPlan ? '계획단계 맞추기(날짜·연도·팀·2120B)' : byRules ? '조서 규칙 고정 문구 넣음' : '다른 회사 조서에서 체크·문구 가져옴'} — ${srcLabel}, ${chosen.length}칸(${[...by.keys()].join(', ')}) · 노랑`);
      const url = URL.createObjectURL(new Blob([book.bytes as Uint8Array<ArrayBuffer>], { type: XLSX }));
      const a = document.createElement('a'); a.href = url; a.download = versionedName(book.fileName, book.version); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      await onBooks();
      setCands(null);
      setMsg(`v${book.version}을 만들고 내려받았습니다 — ${srcLabel}의 ${chosen.length}칸을 넣었습니다(칸·탭 노랑). 회사 사실과 맞는지 엑셀에서 확인하세요.`);
    } catch (e) { setErr(e instanceof Error ? e.message : '넣지 못했습니다.'); } finally { setBusy(''); }
  }

  const grouped = useMemo(() => {
    const m = new Map<string, MarkCandidate[]>();
    for (const c of cands ?? []) m.set(c.sheet, [...(m.get(c.sheet) ?? []), c]);
    return [...m];
  }, [cands]);
  const toggle = (k: string) => setOn((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div style={{ marginTop: 14, padding: 10, border: '1px solid var(--line)', borderRadius: 8, background: 'var(--surface-2)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <b style={{ fontSize: 'var(--fs-2)' }}>{stage === 2 ? '📅 2110-2 맞추기 · ☑ 체크·문구 가져오기' : stage === 1 ? '📅 계획단계 맞추기 · ☑ 체크·문구 가져오기' : '☑ 체크·문구 가져오기 — 조서 규칙 · 다른 회사 조서'}</b>
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>— 후보를 보고 고른 칸만 넣습니다</span>
        <button className="btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setOpen((v) => !v)}>{open ? '접기' : '열기'}</button>
      </div>
      {open && (
        <div style={{ marginTop: 8, fontSize: 'var(--fs-1)' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select value={pick} onChange={(e) => { setPick(e.target.value); setCands(null); setPlan(null); }} disabled={!sources}>
              {!sources && <option>불러오는 중…</option>}
              {sources && <option value={PLAN}>{stage === 2 ? '📅 2110-2 맞추기 — 감사유형 · 전기 감사보고서일 · 뉴스 확인 시점' : stage === 1 ? '📅 계획단계 맞추기 — 2110-1 TPE · kick-off 회의록 · 2120B(재무비율)' : '📅 계획단계 맞추기 — 2110-1 TPE · kick-off 회의록 · 2110-2 · 2120B(재무비율)'}</option>}
              {sources && <option value={RULES}>📌 JAYTAX 조서 규칙 — 고정 문구(ERP · 조서번호 연결 · 해당없음)</option>}
              {sources?.map((s) => (
                <option key={s.engagementId} value={s.engagementId}>
                  {s.sameBasis ? '★ ' : ''}{s.entity} FY{s.fy} · v{s.book.version}{s.book.kind === '최종본' ? '(최종본)' : ''}{s.basis ? ` · ${s.basis}` : ''}
                </option>
              ))}
            </select>
            {SECTIONS.map((s) => (
              <label key={s.key} style={{ whiteSpace: 'nowrap' }}>
                <input type="checkbox" checked={secs.has(s.key)} onChange={() => setSecs((p) => { const n = new Set(p); if (n.has(s.key)) n.delete(s.key); else n.add(s.key); return n; })} /> {s.label}
              </label>
            ))}
            <button className="btn-sm btn-p" disabled={(!src && !byRules && !byPlan) || !secs.size || !!busy} onClick={() => void find()}>{busy === 'find' ? '찾는 중…' : '후보 찾기'}</button>
          </div>
          <div style={{ color: 'var(--ink-3)', marginTop: 4 }}>📅 계획단계 = 토의일·kick-off 일시는 2110 감사계획일, 토의참여자 「업무수행이사 + 다른 회계사 둘」, 중간감사는 당해·재고실사·기말은 다음 해(없으면 n/a), 2110-2 감사유형·전기 감사보고서일(전기 DSD)·뉴스 확인 시점, 2120B 당기·전기는 2120A 금액. 📌 조서 규칙 = 1100·1100A·1200 「ERP 에서 수행함」, 초도면 1100A·계속이면 1101A 체크(표지 수임구분), 2100→2100A·2120→2120A 연결, 2131 해당없음, 왜곡표시 집계표(8100B) 해당사항 없음 — 8000 감사종결을 켜세요. ★ = 같은 조서 기준. 지금 판 v{latest.version}에서 찾습니다. 다른 회사 이름·금액·날짜가 든 것과 「계속감사」에 체크한 것은 기본으로 빼 둡니다.</div>

          {byPlan && plan && (
            <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span>전기 감사보고서일</span>
              <input type="date" value={reportDate} onChange={(e) => changeReportDate(e.target.value)} />
              <span style={{ color: 'var(--ink-3)' }}>
                {plan.dsd ? (plan.readDate ? (reportDate === plan.readDate ? (plan.saved ? '전에 확인해 둔 날짜입니다' : '전기 DSD 본문에서 읽음 — 맞는지 보고 다르면 고치세요') : `고침(읽은 값 ${plan.readDate}) — 넣을 때 기억합니다`) : '전기 DSD 에서 찾지 못했습니다 — 직접 넣으세요') : '전기 DSD 가 없습니다 — 직접 넣으세요'}
              </span>
            </div>
          )}
          {cands && (cands.length === 0 ? (
            <div style={{ marginTop: 8, color: 'var(--ink-3)' }}>가져올 것이 없습니다 — 같은 양식 문장이 없거나 우리 칸이 이미 채워져 있습니다.</div>
          ) : (
            <div style={{ marginTop: 8 }}>
              <div style={{ maxHeight: 360, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 6, background: '#fff' }}>
                <table className="tbl" style={{ fontSize: 'var(--fs-1)' }}>
                  <thead><tr><th style={{ width: 28 }}></th><th style={{ width: 110 }}>시트·칸</th><th style={{ width: 90 }}>무엇</th><th>가져올 글</th></tr></thead>
                  <tbody>
                    {grouped.map(([sheet, list]) => list.map((c, i) => (
                      <tr key={key(c)} style={c.warn ? { background: '#FFF7ED' } : undefined}>
                        <td style={{ textAlign: 'center' }}><input type="checkbox" checked={on.has(key(c))} onChange={() => toggle(key(c))} /></td>
                        <td>{i === 0 ? <b>{sheet}</b> : ''} {c.ref}</td>
                        <td>{c.what.join('·')}{c.warn && <div style={{ color: 'var(--bad)', fontSize: 'var(--fs-0)' }}>⚠ {c.warn}</div>}</td>
                        <td style={{ whiteSpace: 'pre-wrap' }}>{c.to === '' ? <span style={{ color: 'var(--ink-4)' }}>(지움) {c.from.slice(0, 60)}</span> : c.to.length > 260 ? `${c.to.slice(0, 260)}…` : c.to}</td>
                      </tr>
                    )))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
                <button className="btn-sm" onClick={() => setOn(new Set(cands.map(key)))}>모두 고르기</button>
                <button className="btn-sm" onClick={() => setOn(new Set())}>모두 빼기</button>
                <span style={{ color: 'var(--ink-3)' }}>{on.size} / {cands.length}칸</span>
                <button className="btn-sm btn-p" style={{ marginLeft: 'auto' }} disabled={!canWrite || !on.size || !!busy} onClick={() => void apply()}>
                  {busy === 'apply' ? '넣는 중…' : `고른 ${on.size}칸 넣어 v${latest.version + 1} 만들기`}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
