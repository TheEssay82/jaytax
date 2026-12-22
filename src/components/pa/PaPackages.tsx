// 결산지원 방 ③ 종속회사 연결 패키지(연결 방만, 설계 §6 3단계 · 마이그 0244).
//   한 줄 = 종속회사 한 곳. 넵튠 담당자가 모아서 올린다(사용자 2026-12-22 결정 — 종속회사 계정은 만들지 않음).
//   패키지 엑셀을 올리면 브라우저가 Cover · TB 를 읽어 기간 · 자산 · 부채 · 자본 · 순이익 · 차대 일치를 붙인다.
//   건을 누르면 요청자료와 같은 칸(파일 · 대화 · 확인 · 보완요청 · 내부 메모)이 열린다.
import { Fragment, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { listPaRequests, addPaPackages, type PaRequest, type PaRoom } from '../../lib/paApi';
import { Badge, RequestDetail } from './PaRequestBoard';

const td: React.CSSProperties = { padding: '6px 8px', borderBottom: '1px solid var(--rule)', fontSize: 'var(--fs-1)', verticalAlign: 'top' };
const th: React.CSSProperties = { ...td, background: '#F1F5F9', fontWeight: 700, textAlign: 'left', whiteSpace: 'nowrap' };
const num: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const won = (n: number | null | undefined) => (n == null ? '—' : n < 0 ? `(${Math.abs(Math.round(n)).toLocaleString()})` : Math.round(n).toLocaleString());
const when = (s: string) => { const d = new Date(s); const p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

export default function PaPackages({ room, staff, reloadSignal = 0 }: { room: PaRoom; staff: boolean; reloadSignal?: number }) {
  const { profileName, readonly } = useAuth();
  const canWrite = staff ? !readonly : room.status === '진행' && !readonly;
  const [rows, setRows] = useState<PaRequest[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setRows((await listPaRequests(room.key)).filter((r) => r.kind === 'pkg')); setErr(null); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); setRows([]); }
  }, [room.key]);
  useEffect(() => { setRows(null); setOpenId(null); void load(); }, [load, reloadSignal]);

  const run = async (f: () => Promise<void>, done?: string) => {
    setBusy(true); setErr(null); setMsg(null);
    try { await f(); if (done) setMsg(done); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const live = (rows ?? []).filter((r) => !r.closed);
  const got = live.filter((r) => r.files.length > 0).length;
  const ok = live.filter((r) => r.status === '확인').length;
  const bad = live.filter((r) => r.files.at(-1)?.parsed?.balanced === false).length;

  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        <b style={{ color: 'var(--navy)' }}>③ 종속회사 패키지</b>
        {rows && rows.length > 0 && (
          <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-2)' }}>
            {live.length}곳 · 받음 <b>{got}</b> · 확인 <b style={{ color: '#15803D' }}>{ok}</b>
            {bad > 0 && <> · <b style={{ color: '#DC2626' }}>차대 불일치 {bad}</b></>}
          </span>
        )}
        {staff && canWrite && adding === null && (
          <button className="btn-sm" style={{ marginLeft: 'auto' }} disabled={busy} onClick={() => setAdding('')}>＋ 종속회사 더하기</button>
        )}
      </div>
      <div style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', marginBottom: 6 }}>
        {staff ? '회사 담당자가 종속회사 패키지를 모아 회사별 줄에 올립니다. 엑셀을 올리면 Cover · TB 를 읽어 기간 · 합계 · 차대 일치를 보입니다.'
          : '종속회사마다 연결 패키지 엑셀을 해당 줄에 올려 주세요. 올리면 「제출」이 되고, 합계가 맞는지 바로 보입니다.'}
      </div>

      {adding !== null && (
        <div style={{ background: '#F8FAFC', border: '1px solid var(--rule)', borderRadius: 6, padding: 8, marginBottom: 8 }}>
          <textarea value={adding} onChange={(e) => setAdding(e.target.value)} rows={3} style={{ width: '100%' }}
            placeholder="종속회사 이름 — 한 줄에 하나(쉼표로 나눠도 됩니다)" />
          <button className="btn-p" disabled={busy || !adding.trim()} onClick={() => void run(async () => {
            const n = await addPaPackages(room.key, adding.split(/[\n,]/));
            setAdding(null);
            setMsg(n ? `${n}곳을 더했습니다.` : '새로 더할 회사가 없습니다(이미 있는 이름).');
          })}>더하기</button>{' '}
          <button className="btn-sm" onClick={() => setAdding(null)}>취소</button>
        </div>
      )}

      {err && <div style={{ color: '#DC2626', fontSize: 'var(--fs-1)', marginBottom: 6 }}>{err}</div>}
      {msg && <div style={{ color: '#15803D', fontSize: 'var(--fs-1)', marginBottom: 6 }}>{msg}</div>}

      {rows === null ? <div style={{ color: 'var(--ink-3)' }}>불러오는 중…</div>
        : rows.length === 0 ? <div style={{ color: 'var(--ink-3)', padding: 12 }}>{staff ? '아직 종속회사가 없습니다. 「＋ 종속회사 더하기」로 넣어 주세요.' : '아직 받을 패키지 목록이 없습니다.'}</div>
          : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={th}>종속회사</th><th style={th}>상태</th><th style={th}>최신 파일</th><th style={th}>기간</th>
                    <th style={th}>자산</th><th style={th}>부채</th><th style={th}>자본</th><th style={th}>당기순이익</th><th style={th}>차대</th><th style={th}>대화</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const open = openId === r.id;
                    const f = r.files.at(-1);
                    const p = f?.parsed ?? null;
                    return (
                      <Fragment key={r.id}>
                        <tr onClick={() => setOpenId(open ? null : r.id)} style={{ cursor: 'pointer', background: open ? '#F8FAFC' : undefined, opacity: r.closed ? 0.5 : 1 }}>
                          <td style={{ ...td, fontWeight: 700 }}>{r.content}{r.closed && <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}> (닫힘)</span>}</td>
                          <td style={td}><Badge s={r.status} /></td>
                          <td style={td}>{f ? <>{f.name}<div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-0, 11px)' }}>{when(f.at)} · {r.files.length}개</div></> : <span style={{ color: 'var(--ink-3)' }}>—</span>}</td>
                          <td style={{ ...td, whiteSpace: 'nowrap' }}>{p?.periodTo ? `~${p.periodTo}` : '—'}</td>
                          <td style={num}>{won(p?.assets)}</td><td style={num}>{won(p?.liabilities)}</td><td style={num}>{won(p?.equity)}</td><td style={num}>{won(p?.netIncome)}</td>
                          <td style={{ ...td, whiteSpace: 'nowrap', fontWeight: 700, color: p?.balanced === true ? '#15803D' : p?.balanced === false ? '#DC2626' : 'var(--ink-3)' }}>
                            {p?.balanced === true ? '일치' : p?.balanced === false ? '불일치' : f ? <span title={p?.unread.join(' · ') || '엑셀이 아님'} style={{ fontWeight: 400 }}>양식 다름 — 파일만 받음</span> : ''}
                          </td>
                          <td style={{ ...td, textAlign: 'center' }}>{r.msgs.length || ''}</td>
                        </tr>
                        {open && (
                          <tr><td colSpan={10} style={{ ...td, background: '#F8FAFC' }}>
                            <RequestDetail r={r} room={room} staff={staff} ro={readonly} canWrite={canWrite && !r.closed} busy={busy} run={run} profileName={profileName} />
                          </td></tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
    </div>
  );
}
