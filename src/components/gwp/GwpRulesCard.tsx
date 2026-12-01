// ④ 조서 규칙 — 조서마다 단계·갱신유형·적용조건과 고정 문구를 화면에서 고친다(사용자 2026-12-02, 0217·0218).
// ③ 엑셀 조서 현황의 「규칙」 열과 「☑ 체크·문구 가져오기」의 「📌 JAYTAX 조서 규칙」이 이 표를 쓴다.
// 같은 번호가 기준·양식 연도마다 다른 조서일 수 있다(2026 소규모 8100A/8100B) — 기준·시작/끝 연도로 갈라 둔다.
import { useEffect, useMemo, useState } from 'react';
import { listPaperRules, savePaperRule, deletePaperRule } from '../../lib/gwpApi';
import { applyPhrase, ruleLine, type PaperRule, type Phrase } from '../../lib/gwpRules';

const BASES = ['', '소규모감사기준', '일반기업회계기준', 'K-IFRS'] as const;
const SECTIONS = ['공통', '1000 감사계약', '2000 위험평가', '3000 위험대응', '8000 감사완결', '범위 밖'];
const STAGES = ['계획', '중간', '기말', '공통'];
const CARRY = ['그대로', '날짜·담당자', '새로 작성', '누적', '참고', '첨부', '시스템'];
const APPLIES = ['항상', '조건부', '해당없음'];
const KINDS: { v: Phrase['kind']; t: string }[] = [
  { v: 'tick', t: '상자 체크 — 문구 뒤 [ ] → [ V ] (괄호도)' },
  { v: 'paren', t: '조서번호 — 문구 뒤 빈 ( ) 를 채움' },
  { v: 'append', t: '기재 — 문구 뒤 빈 줄에 적음' },
  { v: 'none', t: '왜곡표시 없음 — 집계표 예시 지우고 「해당사항 없음」' },
];
const blank = (): PaperRule => ({ basis: null, code: '', title: '', section: '2000 위험평가', stages: ['계획'], carry: '그대로', applies: '항상', condition: '', note: '', phrases: [], sinceFy: null, untilFy: null, sort: 500 });
const blankPhrase = (): Phrase => ({ kind: 'tick', after: '', paren: '', label: '' });

export default function GwpRulesCard({ canWrite }: { canWrite: boolean }) {
  const [rules, setRules] = useState<PaperRule[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [sec, setSec] = useState('전체');
  const [edit, setEdit] = useState<PaperRule | null>(null);
  const [sample, setSample] = useState('');

  const load = () => listPaperRules().then(setRules).catch((e) => setErr(e instanceof Error ? e.message : '규칙을 읽지 못했습니다.'));
  useEffect(() => { void load(); }, []);

  const shown = useMemo(() => rules.filter((r) =>
    (sec === '전체' || r.section === sec)
    && (!q.trim() || [r.code, r.title, r.condition, r.note].some((x) => (x ?? '').includes(q.trim())))), [rules, q, sec]);

  async function save() {
    if (!edit) return;
    setBusy(true); setErr(null);
    try {
      await savePaperRule({ ...edit, phrases: edit.phrases.filter((p) => p.kind === 'none' || p.after.trim()).map(cleanPhrase) });
      await load();
      setMsg(`${edit.code} 규칙을 저장했습니다.`);
      setEdit(null);
    } catch (e) { setErr(e instanceof Error ? e.message : '저장하지 못했습니다.'); } finally { setBusy(false); }
  }
  async function remove(r: PaperRule) {
    if (!r.id || !confirm(`${r.code} ${r.title ?? ''} 규칙을 지울까요?\n③ 엑셀 조서 현황의 규칙 표시와 고정 문구가 사라집니다.`)) return;
    setBusy(true); setErr(null);
    try { await deletePaperRule(r.id); await load(); setMsg(`${r.code} 규칙을 지웠습니다.`); setEdit(null); }
    catch (e) { setErr(e instanceof Error ? e.message : '지우지 못했습니다.'); } finally { setBusy(false); }
  }
  const set = (p: Partial<PaperRule>) => setEdit((x) => (x ? { ...x, ...p } : x));
  const setPh = (i: number, p: Partial<Phrase>) => setEdit((x) => (x ? { ...x, phrases: x.phrases.map((y, k) => (k === i ? { ...y, ...p } : y)) } : x));

  // 미리보기 — 붙여 넣은 칸 글에 문구를 차례로 대 본다(초도/계속 조건은 둘 다 대 봄).
  const preview = useMemo(() => {
    if (!edit || !sample.trim()) return null;
    let t = sample; const hit: string[] = [];
    for (const p of edit.phrases) { if (!p.after.trim()) continue; const n = applyPhrase(t, cleanPhrase(p)); if (n != null) { t = n; hit.push(p.label || p.after); } }
    return { text: t, hit };
  }, [edit, sample]);

  return (
    <div className="card">
      <div className="chdr">④ 조서 규칙 <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>— 조서마다 단계·갱신유형·적용조건·고정 문구. ③ 엑셀 조서 현황과 「📌 JAYTAX 조서 규칙」이 씁니다.</span></div>
      {err && <div className="alert-w">{err}</div>}
      {msg && <div className="alert-s" style={{ fontSize: 'var(--fs-2)' }}>{msg}</div>}
      <div className="sbar">
        <select value={sec} onChange={(e) => setSec(e.target.value)}>
          <option>전체</option>{SECTIONS.map((s) => <option key={s}>{s}</option>)}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="번호·조서명·조건 찾기" style={{ width: 200 }} />
        <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>{shown.length} / {rules.length}개</span>
        {canWrite && <button className="btn-sm btn-p" style={{ marginLeft: 'auto' }} onClick={() => { setEdit(blank()); setSample(''); }}>+ 새 규칙</button>}
      </div>

      {edit && (
        <div style={{ border: '1px solid var(--navy)', borderRadius: 8, padding: 10, margin: '8px 0', background: '#F7FAFF', fontSize: 'var(--fs-1)' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <L t="번호"><input value={edit.code} onChange={(e) => set({ code: e.target.value })} style={{ width: 110 }} placeholder="1100 · 2700A-1" /></L>
            <L t="조서명"><input value={edit.title ?? ''} onChange={(e) => set({ title: e.target.value })} style={{ width: 280 }} /></L>
            <L t="묶음"><select value={edit.section ?? ''} onChange={(e) => set({ section: e.target.value })}>{SECTIONS.map((s) => <option key={s}>{s}</option>)}</select></L>
            <L t="조서 기준"><select value={edit.basis ?? ''} onChange={(e) => set({ basis: e.target.value || null })}>{BASES.map((b) => <option key={b} value={b}>{b || '모든 기준'}</option>)}</select></L>
            <L t="양식 연도"><span><input type="number" value={edit.sinceFy ?? ''} onChange={(e) => set({ sinceFy: e.target.value ? Number(e.target.value) : null })} style={{ width: 70 }} placeholder="처음" /> ~ <input type="number" value={edit.untilFy ?? ''} onChange={(e) => set({ untilFy: e.target.value ? Number(e.target.value) : null })} style={{ width: 70 }} placeholder="계속" /></span></L>
            <L t="차례"><input type="number" value={edit.sort} onChange={(e) => set({ sort: Number(e.target.value) || 0 })} style={{ width: 60 }} /></L>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 6 }}>
            <L t="단계"><span>{STAGES.map((s) => (
              <label key={s} style={{ marginRight: 6 }}><input type="checkbox" checked={edit.stages.includes(s)}
                onChange={(e) => set({ stages: e.target.checked ? [...edit.stages, s] : edit.stages.filter((x) => x !== s) })} /> {s}</label>
            ))}</span></L>
            <L t="갱신유형"><select value={edit.carry ?? ''} onChange={(e) => set({ carry: e.target.value || null })}><option value="">—</option>{CARRY.map((c) => <option key={c}>{c}</option>)}</select></L>
            <L t="적용"><select value={edit.applies ?? ''} onChange={(e) => set({ applies: e.target.value || null })}>{APPLIES.map((a) => <option key={a}>{a}</option>)}</select></L>
            <L t="적용조건 · 메모(첫 「 · 」 앞이 표에 보임)"><input value={edit.condition ?? ''} onChange={(e) => set({ condition: e.target.value })} style={{ width: 360 }} /></L>
          </div>
          <div style={{ marginTop: 6 }}><L t="시스템이 하는 일(메모)"><input value={edit.note ?? ''} onChange={(e) => set({ note: e.target.value })} style={{ width: '100%' }} /></L></div>

          <div style={{ marginTop: 10, fontWeight: 700 }}>📌 고정 문구 <span style={{ fontWeight: 400, color: 'var(--ink-3)' }}>— 「☑ 체크·문구 가져오기」의 조서 규칙 후보가 됩니다. 문구는 엑셀 칸 글 그대로(앞부분 일부면 됩니다).</span></div>
          <table className="tbl" style={{ fontSize: 'var(--fs-1)', marginTop: 4 }}>
            <thead><tr><th style={{ width: 230 }}>종류</th><th>이 문구 뒤에</th><th style={{ width: 120 }}>괄호·적을 글</th><th style={{ width: 110 }}>조건</th><th style={{ width: 180 }}>표에 보일 이름</th><th style={{ width: 40 }}></th></tr></thead>
            <tbody>
              {edit.phrases.map((p, i) => (
                <tr key={i}>
                  <td><select value={p.kind} onChange={(e) => setPh(i, { kind: e.target.value as Phrase['kind'] })} style={{ width: '100%' }}>{KINDS.map((k) => <option key={k.v} value={k.v}>{k.t}</option>)}</select></td>
                  <td><input value={p.after} onChange={(e) => setPh(i, { after: e.target.value })} style={{ width: '100%' }} placeholder="또는 별도 조서에서 검토함" /></td>
                  <td><input value={(p.kind === 'tick' ? p.paren : p.value) ?? ''} onChange={(e) => setPh(i, p.kind === 'tick' ? { paren: e.target.value } : { value: e.target.value })} style={{ width: '100%' }} placeholder={p.kind === 'tick' ? 'ERP (없으면 비움)' : '2100A · 해당사항 없음'} /></td>
                  <td><select value={p.when ?? ''} onChange={(e) => setPh(i, { when: (e.target.value || undefined) as Phrase['when'] })}><option value="">늘</option><option value="firstYear">초도일 때</option><option value="continuing">계속일 때</option></select></td>
                  <td><input value={p.label} onChange={(e) => setPh(i, { label: e.target.value })} style={{ width: '100%' }} placeholder="ERP 에서 수행함" /></td>
                  <td><button className="btn-sm" onClick={() => set({ phrases: edit.phrases.filter((_, k) => k !== i) })} title="빼기">✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn-sm" style={{ marginTop: 4 }} onClick={() => set({ phrases: [...edit.phrases, blankPhrase()] })}>+ 문구</button>
          {edit.phrases.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <L t="미리보기 — 엑셀 칸 글을 붙여 넣으면 문구를 대 봅니다(조건은 무시)">
                <textarea value={sample} onChange={(e) => setSample(e.target.value)} rows={3} style={{ width: '100%', fontSize: 'var(--fs-1)' }} />
              </L>
              {preview && (
                <div style={{ whiteSpace: 'pre-wrap', background: '#fff', border: '1px solid var(--line)', borderRadius: 6, padding: 6, marginTop: 4 }}>
                  {preview.hit.length ? <b style={{ color: 'var(--good)' }}>✓ {preview.hit.join(' · ')}</b> : <b style={{ color: 'var(--bad)' }}>맞는 문구가 없습니다 — 「이 문구 뒤에」가 칸 글과 글자 그대로 같아야 하고, 상자·괄호가 비어 있어야 합니다.</b>}
                  {'\n'}{preview.text}
                </div>
              )}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn-sm btn-p" disabled={!canWrite || busy || !edit.code.trim()} onClick={() => void save()}>{busy ? '저장 중…' : '저장'}</button>
            <button className="btn-sm" onClick={() => setEdit(null)}>닫기</button>
            {edit.id && canWrite && <button className="btn-sm" style={{ marginLeft: 'auto', color: 'var(--bad)' }} disabled={busy} onClick={() => void remove(edit)}>규칙 지우기</button>}
          </div>
          {edit.updatedEmail && <div style={{ color: 'var(--ink-4)', marginTop: 4 }}>마지막으로 고친 사람 {edit.updatedEmail} · {edit.updatedAt?.slice(0, 16).replace('T', ' ')}</div>}
        </div>
      )}

      <div className="tbl-wide">
        <table className="tbl" style={{ fontSize: 'var(--fs-1)' }}>
          <thead><tr style={{ background: 'var(--surface-2)' }}>
            <th style={{ width: 110 }}>묶음</th><th style={{ width: 110 }}>번호</th><th>조서명</th><th style={{ width: 120 }}>기준 · 연도</th>
            <th style={{ width: 230 }}>단계 · 갱신 · 적용</th><th style={{ width: 50 }}>📌</th><th style={{ width: 60 }}></th>
          </tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id ?? `${r.basis}-${r.code}-${r.sinceFy}`} style={r.applies === '해당없음' || r.section === '범위 밖' ? { opacity: 0.6 } : undefined}>
                <td style={{ color: 'var(--ink-3)' }}>{r.section}</td>
                <td><b>{r.code}</b></td>
                <td title={[r.condition, r.note].filter(Boolean).join(' / ')}>{r.title}</td>
                <td style={{ color: 'var(--ink-3)' }}>{r.basis ? r.basis.replace('감사기준', '').replace('회계기준', '') : '모두'}{r.sinceFy || r.untilFy ? ` · ${r.sinceFy ?? ''}~${r.untilFy ?? ''}` : ''}</td>
                <td>{ruleLine(r)}</td>
                <td style={{ textAlign: 'center' }}>{r.phrases.length || ''}</td>
                <td><button className="btn-sm" onClick={() => { setEdit(structuredClone(r)); setSample(''); }}>{canWrite ? '고치기' : '보기'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function L({ t, children }: { t: string; children: React.ReactNode }) {
  return <label style={{ display: 'flex', flexDirection: 'column', gap: 2, color: 'var(--ink-3)', fontSize: 'var(--fs-0)' }}>{t}{children}</label>;
}
/** 저장 꼴 — 종류에 안 쓰는 칸은 버린다. */
function cleanPhrase(p: Phrase): Phrase {
  const out: Phrase = { kind: p.kind, after: p.after.trim(), label: p.label.trim() || p.after.trim() };
  if (p.kind === 'tick' && p.paren?.trim()) out.paren = p.paren.trim();
  if (p.kind !== 'tick') out.value = (p.value ?? '').trim();
  if (p.when) out.when = p.when;
  return out;
}
