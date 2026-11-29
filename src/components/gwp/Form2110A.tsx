// 2110A 업무분장표 입력 — 절차마다 담당자. 열은 조서 머리 줄 그대로(명진 3열, 알티스트·윤성 7열). 해마다 거의 같아 「확인」이 주된 일이다.
//
// 사람은 목록에서 고른다(감사 회계사 정우철·조현규·김준성 + 이미 적힌 이름 + 직접 입력한 이름). 줄을 체크해 한꺼번에 바꾼다
// — 고른 사람을 고른 열(중간감사·기말감사·검토)에(사용자 2026-11-30 태양빛 「체크해서 일괄로 정우철·김준성·다른 이름으로」).
import { useState } from 'react';
import { isReviewCol, norm2110A, type Paper2110A, type AssignRow } from '../../lib/gwpPaper2110A';
import { CPA_OPTIONS } from '../../lib/bizRegistryApi';

const OTHER = '__other__';

export default function Form2110A({ value: raw, onChange, readOnly, partner, author, onReset }: {
  value: Paper2110A;
  onChange: (v: Paper2110A) => void;
  readOnly: boolean;
  partner: string;
  author: string | null;
  /** 최신 엑셀 판의 값으로 되돌린다 */ onReset?: () => void;
}) {
  const value = norm2110A(raw);
  const { cols } = value;
  const [extra, setExtra] = useState<string[]>([]);
  // 고를 사람 — 감사 회계사(CPA_OPTIONS) + 파트너·작성자 + 이미 적힌 이름 + 직접 입력한 이름.
  const names = [...new Set([...CPA_OPTIONS, partner, author ?? '', ...extra, ...value.rows.flatMap((r) => r.vals)].filter((x) => x && x !== 'N/A'))];
  const [pick, setPick] = useState<string>(author && (CPA_OPTIONS as readonly string[]).includes(author) ? author : CPA_OPTIONS[0]);
  const [typed, setTyped] = useState('');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [useCols, setUseCols] = useState<Set<number>>(() => new Set(cols.map((c, k) => (isReviewCol(c) ? -1 : k)).filter((k) => k >= 0)));

  const set = (i: number, patch: Partial<AssignRow>) => onChange({ ...value, rows: value.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const setVal = (i: number, k: number, v: string) => set(i, { vals: value.rows[i].vals.map((x, j) => (j === k ? v : x)) });
  const all = (f: (r: AssignRow) => string[]) => onChange({ ...value, rows: value.rows.map((r) => (r.heading ? r : { ...r, vals: f(r) })) });
  const mid = cols.indexOf('중간감사'), fin = cols.indexOf('기말감사');
  const items = value.rows.map((r, i) => (r.heading ? -1 : i)).filter((i) => i >= 0);
  const who = pick === OTHER ? typed.trim() : pick;

  function applyChecked() {
    if (!who || !sel.size || !useCols.size) return;
    if (pick === OTHER && !names.includes(who)) setExtra((x) => [...x, who]);
    onChange({ ...value, rows: value.rows.map((r, i) => (!sel.has(i) || r.heading ? r : { ...r, vals: r.vals.map((v, k) => (useCols.has(k) ? who : v)) })) });
  }
  const toggle = (i: number) => setSel((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const allOn = items.length > 0 && items.every((i) => sel.has(i));

  if (!value.rows.length) return <div style={{ color: 'var(--warn)' }}>조서에서 「중간감사 · 기말감사」 표를 찾지 못했습니다.</div>;

  return (
    <div>
      <div style={{ fontSize: 'var(--fs-2)', color: 'var(--ink-2)', lineHeight: 1.7, marginBottom: 8 }}>
        작년 값을 그대로 불러왔습니다. 바뀐 사람이 없으면 그대로 <b>「확인」</b>을 누르세요(탭이 초록이 됩니다).
      </div>
      {!readOnly && (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
            <button className="btn-sm" onClick={() => all((r) => r.vals.map((v, k) => (isReviewCol(cols[k]) && v && v !== 'N/A' ? partner : v)))}>검토를 모두 {partner}로</button>
            {mid >= 0 && fin >= 0 && (
              <button className="btn-sm" onClick={() => all((r) => r.vals.map((v, k) => (k === fin && !v && r.vals[mid] ? r.vals[mid] : v)))}>빈 기말감사 칸 = 중간감사 담당</button>
            )}
            {onReset && <button className="btn-sm" onClick={onReset}>엑셀(최신 판) 값으로 되돌리기</button>}
          </div>
          {/* 체크한 줄 한꺼번에 바꾸기 */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: '7px 10px', marginBottom: 8, borderRadius: 'var(--r-sm)', background: 'var(--surface-2)', fontSize: 'var(--fs-2)' }}>
            <b style={{ color: 'var(--navy)' }}>체크한 줄 {sel.size}개</b>
            <span>을</span>
            <select className="btn-sm" value={pick} onChange={(e) => setPick(e.target.value)}>
              {names.map((n) => <option key={n} value={n}>{n}</option>)}
              <option value={OTHER}>직접 입력…</option>
            </select>
            {pick === OTHER && (
              <input className="btn-sm" style={{ width: 90 }} placeholder="이름" value={typed} onChange={(e) => setTyped(e.target.value)} />
            )}
            <span>로 —</span>
            {cols.map((c, k) => (
              <label key={c} style={{ whiteSpace: 'nowrap' }}>
                <input type="checkbox" checked={useCols.has(k)}
                  onChange={(e) => setUseCols((s) => { const n = new Set(s); if (e.target.checked) n.add(k); else n.delete(k); return n; })} /> {c}
              </label>
            ))}
            <button className="btn-sm btn-sm-navy" disabled={!who || !sel.size || !useCols.size} onClick={applyChecked}>체크한 줄에 적용</button>
            {sel.size > 0 && <button className="btn-sm" onClick={() => setSel(new Set())}>체크 풀기</button>}
          </div>
        </>
      )}
      <div style={{ overflowX: 'auto' }}>
        <table className="tbl">
          <thead><tr style={{ background: 'var(--surface-2)' }}>
            {!readOnly && (
              <th style={{ width: 30 }}>
                <input type="checkbox" title="모두 체크 / 풀기" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(items))} />
              </th>
            )}
            <th>감사 절차</th>
            {cols.map((c) => <th key={c} style={{ width: 110 }}>{c}</th>)}
            {!readOnly && <th style={{ width: 54 }}></th>}
          </tr></thead>
          <tbody>
            {value.rows.map((r, i) => r.heading ? (
              <tr key={i}><td colSpan={cols.length + (readOnly ? 1 : 3)} style={{ fontWeight: 700, background: 'var(--surface-2)' }}>{r.label}</td></tr>
            ) : (
              <tr key={i} style={{ opacity: r.vals.every((v) => !v || v === 'N/A') && r.vals.some((v) => v === 'N/A') ? 0.55 : 1, background: sel.has(i) ? 'var(--navy-bg)' : undefined }}>
                {!readOnly && <td><input type="checkbox" checked={sel.has(i)} onChange={() => toggle(i)} /></td>}
                <td>{r.label}</td>
                {cols.map((c, k) => (
                  <td key={c}>
                    <select className="btn-sm" value={r.vals[k] ?? ''} disabled={readOnly} style={{ width: '100%', minWidth: 80 }}
                      onChange={(e) => setVal(i, k, e.target.value)}>
                      <option value="">—</option>
                      {names.map((n) => <option key={n} value={n}>{n}</option>)}
                      <option value="N/A">N/A</option>
                    </select>
                  </td>
                ))}
                {!readOnly && (
                  <td><button className="btn-sm" title="이 절차를 하지 않음(N/A) — 비어 있는 분기·반기 검토 칸은 그대로" onClick={() => set(i, { vals: r.vals.map((v, k) => (v || k === mid || k === fin || isReviewCol(cols[k]) ? 'N/A' : v)) })}>N/A</button></td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
