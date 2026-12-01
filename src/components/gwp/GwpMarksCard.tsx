// 다른 회사 엑셀 조서에서 체크 표시·덧붙인 글 가져오기(사용자 2026-12-01, gwpBorrowMarks).
// 다른 회사 판을 골라 후보를 보고, 고른 칸만 넣어 새 판(작업중)을 만든다. 넣은 칸은 노랑.
// 맨 앞 출처는 「JAYTAX 조서 규칙」 — 회사 대신 조서 규칙(gwp_paper_rule)의 고정 문구(ERP·조서번호 연결·해당없음)를 후보로 낸다(2026-12-02).
import { useEffect, useMemo, useState } from 'react';
import { strFromU8, strToU8 } from 'fflate';
import { addBook, bookSources, fileBytes, listPaperRules, type BookSource, type GwpBook } from '../../lib/gwpApi';
import { phraseCandidates, isFirstYear } from '../../lib/gwpRules';
import { borrowMarks, type MarkCandidate } from '../../lib/gwpBorrowMarks';
import { readWorkbook } from '../../lib/xlsxRead';
import { buildCatalog } from '../../lib/gwpCatalog';
import { unzip, zip, sheetEntries, forceRecalc } from '../../lib/xlsxTransplant';
import { setCells } from '../../lib/xlsxCells';
import { highlightCells } from '../../lib/xlsxMark';

const SECTIONS = [
  { key: '1', label: '1000 감사계약' }, { key: '2', label: '2000 위험평가' },
  { key: '3', label: '3000 위험대응' }, { key: '8', label: '8000 감사종결' },
];
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const RULES = '__rules__';

export default function GwpMarksCard({ engagementId, latest, basis, fy, canWrite, onBooks, setMsg, setErr }: {
  engagementId: string;
  /** 조서 양식 기준(gwp_year) — 규칙을 고른다 */ basis: string | null;
  fy: number;
  latest: GwpBook;
  canWrite: boolean;
  onBooks: () => Promise<void>;
  setMsg: (s: string) => void;
  setErr: (s: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [sources, setSources] = useState<BookSource[] | null>(null);
  const [pick, setPick] = useState('');
  const [secs, setSecs] = useState<Set<string>>(new Set(['1', '2']));
  const [cands, setCands] = useState<MarkCandidate[] | null>(null);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (!open || sources) return;
    void bookSources(engagementId).then((s) => { setSources(s); setPick(RULES); }).catch((e) => setErr(e instanceof Error ? e.message : '다른 회사 판을 읽지 못했습니다.'));
  }, [open, sources, engagementId, setErr]);

  const byRules = pick === RULES;
  const src = sources?.find((s) => s.engagementId === pick) ?? null;
  const srcLabel = byRules ? 'JAYTAX 조서 규칙(고정 문구)' : src ? `${src.entity} FY${src.fy} v${src.book.version}` : '';
  const key = (c: MarkCandidate) => `${c.sheet}!${c.ref}`;

  async function find() {
    if (!src && !byRules) return;
    setBusy('find'); setCands(null);
    try {
      const want = (c: string) => secs.has(c[0]);
      let r: MarkCandidate[];
      if (byRules) {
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

  async function apply() {
    if ((!src && !byRules) || !cands) return;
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
        files[e.part] = strToU8(setCells(strFromU8(files[e.part]), list.map((c) => (c.to === '' ? { ref: c.ref, clear: true as const } : { ref: c.ref, text: c.to }))));
        highlightCells(files, e.part, list.filter((c) => c.to !== '').map((c) => c.ref));
      }
      forceRecalc(files);                                            // 지운 예시 금액 → 합계 줄도 열 때 다시 계산
      const bytes = zip(files);
      const book = await addBook(latest.engagementId, '작업중', { name: latest.fileName, bytes }, buildCatalog(readWorkbook(bytes)),
        `${byRules ? '조서 규칙 고정 문구 넣음' : '다른 회사 조서에서 체크·문구 가져옴'} — ${srcLabel}, ${chosen.length}칸(${[...by.keys()].join(', ')}) · 노랑`);
      const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: XLSX }));
      const a = document.createElement('a'); a.href = url; a.download = book.fileName; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      await onBooks();
      setCands(null);
      setMsg(`v${book.version}을 만들고 내려받았습니다 — ${srcLabel}의 체크·문구 ${chosen.length}칸을 넣었습니다(노랑). 회사 사실과 맞는지 엑셀에서 확인하세요.`);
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
        <b style={{ fontSize: 'var(--fs-2)' }}>☑ 체크·문구 가져오기 — 조서 규칙 · 다른 회사 조서</b>
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>— 같은 양식 문장의 「[ V ]」·괄호 속·덧붙인 글을, 아직 손대지 않은 칸에만</span>
        <button className="btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setOpen((v) => !v)}>{open ? '접기' : '열기'}</button>
      </div>
      {open && (
        <div style={{ marginTop: 8, fontSize: 'var(--fs-1)' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select value={pick} onChange={(e) => { setPick(e.target.value); setCands(null); }} disabled={!sources}>
              {!sources && <option>불러오는 중…</option>}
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
            <button className="btn-sm btn-p" disabled={(!src && !byRules) || !secs.size || !!busy} onClick={() => void find()}>{busy === 'find' ? '찾는 중…' : '후보 찾기'}</button>
          </div>
          <div style={{ color: 'var(--ink-3)', marginTop: 4 }}>📌 조서 규칙 = 1100·1100A·1200 「ERP 에서 수행함」, 초도면 1100A·계속이면 1101A 체크(표지 수임구분), 2100→2100A·2120→2120A 연결, 2131 해당없음, 왜곡표시 집계표(8100B) 해당사항 없음 — 8000 감사종결을 켜세요. ★ = 같은 조서 기준. 지금 판 v{latest.version}에서 찾습니다. 다른 회사 이름·금액·날짜가 든 것과 「계속감사」에 체크한 것은 기본으로 빼 둡니다.</div>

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
