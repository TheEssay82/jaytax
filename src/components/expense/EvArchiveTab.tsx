// 일반업무관리 › 📊 팀결산시스템 › 🗂️ [인당] 지출결의서 — 결재완료 최종본 보관함(사용자 2026-12-15, 설계 docs/지출결의서/설계.md).
//
// ① 내 결의서(1-b): 본인 「[인당] 결의서 보내기」 책갈피 단추 받기(열쇠는 그 자리에서만) · ERP 열기 · 내 수집 기록.
// ② 보관함(1-a): 팀 → 사람 → 달 고르기, 결의서 목록, 펼치면 줄·결재 이력·첨부 원본.
// ③ 수집 현황 · ④ 대상자는 정남지 과장 참여 뒤(1-d·1-e).
// 「[인당]」은 늘 대괄호까지 쓴다(사용자 2026-12-15).
// 카드번호·계좌번호는 서버가 이미 뒤 4자리만 남겨 저장한다 — 화면은 받은 그대로 보여 준다.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import Empty from '../common/Empty';
import { teamLabel } from '../../lib/teams';
import { logAccess } from '../../lib/accessLogApi';
import { useAuth } from '../../context/AuthContext';
import { evBookmarklet } from '../../lib/evParse';
import { listEvMembers, listEvDocs, loadEvDoc, evAttachUrl, listEvRuns, issueEvKey, type EvRunRow, type EvMember, type EvDocRow, type EvVersion, type EvAttachRow } from '../../lib/evApi';

const won = (n: number) => Math.round(n).toLocaleString();
const kst = (iso: string | null) => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16) : '');
const ymNow = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 7);
function monthRange(ym: string): [string, string] {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return [`${ym}-01`, `${ym}-${String(last).padStart(2, '0')}`];
}
function shiftYm(ym: string, d: number) {
  const [y, m] = ym.split('-').map(Number);
  const t = new Date(y, m - 1 + d, 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
}
const fmtSize = (n: number | null) => (n == null ? '' : n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const chip = (on: boolean): React.CSSProperties => ({
  fontFamily: 'inherit', fontSize: 'var(--fs-1)', borderRadius: 999, padding: '2px 10px', cursor: 'pointer',
  border: `1px solid ${on ? 'var(--accent, #2563EB)' : 'var(--rule)'}`, background: on ? 'var(--accent, #2563EB)' : 'transparent',
  color: on ? '#fff' : 'var(--ink-2)', fontWeight: on ? 700 : 400,
});

type TabKey = 'mine' | 'archive';
const TAB_KEY = 'jaytax:evArchiveTab';
const ERP_URL = 'https://induk.ibcenter.kr/';

export default function EvArchiveTab() {
  const { user } = useAuth();
  const [me, setMe] = useState<EvMember | null | undefined>(undefined);
  const [tab, setTabState] = useState<TabKey | null>(() => {
    try { const v = localStorage.getItem(TAB_KEY); if (v === 'mine' || v === 'archive') return v; } catch { /* 저장소 없음 */ }
    return null;
  });
  const setTab = (t: TabKey) => { setTabState(t); try { localStorage.setItem(TAB_KEY, t); } catch { /* 저장소 없음 */ } };
  useEffect(() => {
    listEvMembers().then((m) => setMe(m.find((x) => x.profile_id && x.profile_id === user?.id) ?? null)).catch(() => setMe(null));
  }, [user?.id]);
  const cur: TabKey = tab ?? (me ? 'mine' : 'archive');
  const tabBtn = (k: TabKey, label: string) => (
    <button onClick={() => setTab(k)} style={{
      fontFamily: 'inherit', fontSize: 'var(--fs-2)', padding: '4px 12px', cursor: 'pointer', border: 'none', background: 'none',
      borderBottom: `2px solid ${cur === k ? 'var(--accent, #2563EB)' : 'transparent'}`, fontWeight: cur === k ? 700 : 400, color: cur === k ? 'var(--ink-1, #111)' : 'var(--ink-3)',
    }}>{label}</button>
  );
  return (
    <div>
      <div className="card" style={{ padding: '10px 14px 0' }}>
        <div className="chdr" style={{ marginBottom: 4 }}>🗂️ [인당] 지출결의서
          <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>팀결산시스템 · IBCENTER 결재완료 최종본 보관함</span>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>{tabBtn('mine', '① 내 결의서')}{tabBtn('archive', '② 보관함')}</div>
      </div>
      {cur === 'mine' ? <MinePane me={me} onArchive={() => setTab('archive')} /> : <ArchivePane />}
    </div>
  );
}

/** ① 내 결의서 — 책갈피 단추 받기와 내 수집 기록. */
function MinePane({ me, onArchive }: { me: EvMember | null | undefined; onArchive: () => void }) {
  const [key, setKey] = useState<string | null>(null);   // 이 화면에서만 들고 있다. 새로고침하면 사라진다.
  const [issuedAt, setIssuedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [runs, setRuns] = useState<EvRunRow[]>([]);
  const linkRef = useRef<HTMLAnchorElement>(null);
  const bm = useMemo(() => (key ? evBookmarklet(key, window.location.origin) : null), [key]);

  useEffect(() => { if (me) { setIssuedAt(me.key_issued_at); listEvRuns(me.id, 10).then(setRuns).catch(() => setRuns([])); } }, [me]);
  // React 는 javascript: 주소를 href 로 넣지 않는다 → 그려진 뒤 직접 붙인다(끌어서 책갈피로 놓는 용도, JAYTAX 화면에선 실행 안 함).
  useEffect(() => { if (bm && linkRef.current) linkRef.current.setAttribute('href', bm); }, [bm]);

  async function issue() {
    if (issuedAt && !window.confirm('단추를 새로 만들면 예전에 받은 단추는 바로 못 씁니다. 새로 만들까요?')) return;
    setBusy(true); setErr(null);
    try { setKey(await issueEvKey()); setIssuedAt(new Date().toISOString()); } catch (e) { setErr(String((e as Error).message ?? e)); } finally { setBusy(false); }
  }

  if (me === undefined) return <div className="card" style={{ padding: 16, color: 'var(--ink-3)' }}>불러오는 중…</div>;
  if (me === null) return (
    <div className="card" style={{ padding: 16 }}>
      <Empty text="[인당] 지출결의서 대상자로 아직 등록되지 않았습니다" hint="대상자 등록(④)은 정남지 과장과 범위를 정한 뒤 엽니다. 다른 사람 결의서는 ② 보관함에서 봅니다."
        action={{ label: '② 보관함 보기', onClick: onArchive }} />
    </div>
  );

  const step: React.CSSProperties = { display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 0', borderTop: '1px solid var(--rule)' };
  const num: React.CSSProperties = { flex: 'none', width: 22, height: 22, borderRadius: 999, background: 'var(--accent, #2563EB)', color: '#fff', fontWeight: 700, fontSize: 'var(--fs-1)', display: 'flex', alignItems: 'center', justifyContent: 'center' };
  return (
    <div>
      <div className="card" style={{ padding: '10px 14px' }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>{me.name} 님의 결재완료 지출결의서를 JAYTAX 로 보내기</div>
        <div style={step}>
          <span style={num}>1</span>
          <div style={{ flex: 1 }}>
            <div><b>「[인당] 결의서 보내기」 단추를 북마크바로 끌어다 놓기</b> <span style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}>(처음 한 번만)</span></div>
            {key ? <div style={{ marginTop: 6, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <a ref={linkRef} draggable onClick={(e) => { e.preventDefault(); alert('누르지 말고 북마크바로 끌어다 놓아 주세요. IBCENTER 화면에서 누르면 동작합니다.'); }}
                style={{ display: 'inline-block', padding: '6px 14px', borderRadius: 999, background: '#2563EB', color: '#fff', fontWeight: 700, textDecoration: 'none', cursor: 'grab' }}>[인당] 결의서 보내기</a>
              <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>← 마우스로 잡아 브라우저 위쪽 북마크바에 놓으세요. 북마크바가 안 보이면 Ctrl+Shift+B(맥은 ⌘+Shift+B).</span>
            </div> : <div style={{ marginTop: 6, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button className="btn-sm" disabled={busy} onClick={issue}>{issuedAt ? '단추 다시 만들기' : '단추 만들기'}</button>
              {issuedAt && <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>{kst(issuedAt).slice(0, 10)}에 받은 단추가 있습니다. 북마크바에 있으면 그대로 쓰시면 됩니다. 잃어버렸을 때만 다시 만드세요(예전 단추는 못 쓰게 됩니다).</span>}
            </div>}
            <div style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', marginTop: 4 }}>단추 안에는 본인 전용 올리기 열쇠가 들어 있습니다. 결의서를 <b>올리기만</b> 할 수 있고, 보관함은 읽지 못합니다. 다른 사람에게 주지 마세요.</div>
            {err && <div style={{ color: '#B91C1C', fontSize: 'var(--fs-1)', marginTop: 4 }}>{err}</div>}
          </div>
        </div>
        <div style={step}>
          <span style={num}>2</span>
          <div style={{ flex: 1 }}>
            <b>IBCENTER 에 로그인</b> <span style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}>(본인 아이디·비밀번호·OTP)</span>
            <button className="btn-sm" style={{ marginLeft: 8 }} onClick={() => window.open(ERP_URL, '_blank', 'noopener')}>ERP 열기 ↗</button>
          </div>
        </div>
        <div style={step}>
          <span style={num}>3</span>
          <div style={{ flex: 1 }}>
            <b>IBCENTER 화면에서 북마크바의 단추 누르기</b>
            <div style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>오른쪽 아래 진행 상자가 뜨고, 상신일 최근 3개월의 결재완료 지출결의서를 읽어 보냅니다. 이미 보낸 것은 건너뛰고, 바뀐 것만 새 판으로 남깁니다. ERP 의 단추는 누르지 않고 읽기만 합니다.</div>
          </div>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <div style={{ padding: '8px 14px', fontWeight: 700 }}>내 수집 기록 <span style={{ fontWeight: 400, fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>최근 10번</span>
          <button className="btn-sm" style={{ marginLeft: 8 }} onClick={onArchive}>내 결의서 보기 → ② 보관함</button></div>
        <table className="tbl" style={{ width: '100%', fontSize: 'var(--fs-2)' }}>
          <thead><tr><th>보낸 때</th><th>결과</th><th style={{ textAlign: 'right' }}>새로</th><th style={{ textAlign: 'right' }}>바뀜</th><th style={{ textAlign: 'right' }}>그대로</th><th style={{ textAlign: 'right' }}>첨부</th><th>메모</th></tr></thead>
          <tbody>
            {!runs.length ? <tr><td colSpan={7} style={{ padding: 0 }}><Empty text="아직 보낸 적이 없습니다" hint="위 1~3 순서대로 해 보세요" /></td></tr>
              : runs.map((r) => <tr key={r.id}>
                <td style={{ whiteSpace: 'nowrap' }}>{kst(r.started_at)}</td>
                <td><span style={{ borderRadius: 999, padding: '0 8px', fontWeight: 700, background: r.status === '성공' ? '#DCFCE7' : r.status === '진행' ? '#E0E7FF' : '#FEE2E2', color: r.status === '성공' ? '#166534' : r.status === '진행' ? '#3730A3' : '#991B1B' }}>{r.status}</span></td>
                <td style={{ textAlign: 'right' }}>{r.n_new}</td><td style={{ textAlign: 'right' }}>{r.n_changed}</td><td style={{ textAlign: 'right' }}>{r.n_same}</td><td style={{ textAlign: 'right' }}>{r.n_attach}</td>
                <td style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>{r.error}</td>
              </tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ArchivePane() {
  const [members, setMembers] = useState<EvMember[]>([]);
  const [team, setTeam] = useState<string>('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [ym, setYm] = useState(ymNow());
  const [docs, setDocs] = useState<EvDocRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    listEvMembers().then((m) => {
      setMembers(m);
      const teams = [...new Set(m.map((x) => x.team))];
      setTeam(teams[0] ?? '');
      setPicked(new Set(m.filter((x) => x.team === (teams[0] ?? '')).map((x) => x.id)));
    }).catch((e) => setErr(String(e.message ?? e)));
  }, []);

  const teams = useMemo(() => [...new Set(members.map((m) => m.team))], [members]);
  const inTeam = members.filter((m) => m.team === team);
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? '';

  useEffect(() => {
    if (!members.length) { setLoading(false); return; }
    const [from, to] = monthRange(ym);
    setLoading(true);
    listEvDocs([...picked], from, to).then(setDocs).catch((e) => setErr(String(e.message ?? e))).finally(() => setLoading(false));
  }, [picked, ym, members.length]);

  function chooseTeam(t: string) {
    setTeam(t);
    setPicked(new Set(members.filter((m) => m.team === t).map((m) => m.id)));
    setOpen(null);
  }
  function toggle(id: string) {
    setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  const total = docs.reduce((s, d) => s + d.amount, 0);

  return (
    <div>
      <div className="card" style={{ padding: '10px 14px' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
          <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', width: 34 }}>팀</span>
          {teams.map((t) => <button key={t} style={chip(t === team)} onClick={() => chooseTeam(t)}>{teamLabel(t)}</button>)}
          {!teams.length && !err && <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>볼 수 있는 대상자가 없습니다</span>}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
          <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', width: 34 }}>사람</span>
          {inTeam.map((m) => <button key={m.id} style={chip(picked.has(m.id))} onClick={() => toggle(m.id)}>{m.name}{m.basket && m.basket !== m.name ? ` → ${m.basket}` : ''}</button>)}
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', width: 34 }}>달</span>
          <button className="btn-sm" onClick={() => setYm(shiftYm(ym, -1))}>◀</button>
          <input type="month" value={ym} onChange={(e) => e.target.value && setYm(e.target.value)}
            style={{ width: 'auto', fontFamily: 'inherit', fontSize: 'var(--fs-2)', fontWeight: 700, padding: '2px 6px', border: '1px solid var(--rule)', borderRadius: 4 }} />
          <button className="btn-sm" onClick={() => setYm(shiftYm(ym, 1))}>▶</button>
          <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>결재완료일 기준</span>
          <span style={{ marginLeft: 'auto', fontSize: 'var(--fs-2)' }}>{docs.length}건 · <b>{won(total)}</b>원</span>
        </div>
        {err && <div style={{ color: '#B91C1C', fontSize: 'var(--fs-1)', marginTop: 6 }}>{err}</div>}
      </div>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="tbl" style={{ width: '100%', fontSize: 'var(--fs-2)' }}>
          <thead><tr>
            <th style={{ width: 24 }}></th><th>결재완료</th><th>사람</th><th>발의번호</th><th>지출결의서번호</th><th>제목</th><th style={{ textAlign: 'right' }}>금액</th><th>판</th>
          </tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={8} style={{ padding: 16, color: 'var(--ink-3)' }}>불러오는 중…</td></tr>
              : !docs.length ? <tr><td colSpan={8} style={{ padding: 0 }}>
                <Empty text={`${ym} 결재완료 결의서가 없습니다`} hint={picked.size ? '아직 수집하지 않았거나 다른 달일 수 있습니다' : '사람을 한 명 이상 고르세요'}
                  action={{ label: '◀ 지난달', onClick: () => setYm(shiftYm(ym, -1)) }} />
              </td></tr>
              : docs.map((d) => (
                <Fragment key={d.id}>
                  <tr onClick={() => setOpen(open === d.id ? null : d.id)} style={{ cursor: 'pointer', background: open === d.id ? 'var(--paper-2, #F8FAFC)' : undefined }}>
                    <td>{open === d.id ? '▾' : '▸'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{kst(d.approved_at)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{nameOf(d.member_id)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{d.wf_no}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{d.exjunpyo_no}</td>
                    <td>{d.title}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{won(d.amount)}</td>
                    <td>{d.latest_version > 1 ? <span style={{ background: '#FEF3C7', color: '#92400E', borderRadius: 999, padding: '0 6px', fontWeight: 700 }} title="수집 뒤 ERP 에서 내용이 바뀌어 새 판으로 남겼습니다">{d.latest_version}판</span> : '1판'}</td>
                  </tr>
                  {open === d.id && <tr><td colSpan={8} style={{ padding: 0 }}><DocDetail doc={d} who={nameOf(d.member_id)} /></td></tr>}
                </Fragment>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DocDetail({ doc, who }: { doc: EvDocRow; who: string }) {
  const [versions, setVersions] = useState<EvVersion[] | null>(null);
  const [atts, setAtts] = useState<EvAttachRow[]>([]);
  const [vi, setVi] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    loadEvDoc(doc.id).then((r) => { setVersions(r.versions); setAtts(r.attachments); }).catch((e) => setErr(String(e.message ?? e)));
  }, [doc.id]);

  async function openAtt(a: EvAttachRow, download: boolean) {
    try {
      const url = await evAttachUrl(a.storage_path, download ? a.file_name : undefined);
      void logAccess(download ? 'export' : 'view', { target: '[인당] 지출결의서 첨부', subjectName: who, detail: { wf_no: doc.wf_no, file: a.file_name } });
      window.open(url, '_blank', 'noopener');
    } catch (e) { setErr(String((e as Error).message ?? e)); }
  }

  if (err) return <div style={{ padding: 12, color: '#B91C1C' }}>{err}</div>;
  if (!versions) return <div style={{ padding: 12, color: 'var(--ink-3)' }}>불러오는 중…</div>;
  const v = versions[vi];
  if (!v) return <div style={{ padding: 12 }}>저장된 판이 없습니다</div>;
  const h = v.header;
  const sum = v.lines.reduce((s, l) => s + l.total, 0);
  const box: React.CSSProperties = { border: '1px solid var(--rule)', borderRadius: 6, padding: '8px 10px', background: 'var(--paper, #fff)' };

  return (
    <div style={{ padding: 12, display: 'grid', gap: 10, background: 'var(--paper-2, #F8FAFC)' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
        <div style={box}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>머리</div>
          <div style={{ fontSize: 'var(--fs-1)', lineHeight: 1.7 }}>
            신청 {h.dept} ( {h.writer} ) · 거래유형 {h.tradeType}<br />
            자금집행예정 {h.planDate ?? '-'} · 합계 <b>{won(h.amount)}</b>원{sum !== h.amount && <span style={{ color: '#B91C1C' }}> (줄 합계 {won(sum)} — 다름)</span>}<br />
            {h.card && <>카드 {h.card}<br /></>}
            {h.memo && <>비고 {h.memo}</>}
          </div>
          {versions.length > 1 && <div style={{ marginTop: 6, display: 'flex', gap: 4 }}>
            {versions.map((x, i) => <button key={x.id} style={chip(i === vi)} onClick={() => setVi(i)}>{x.version}판 · {kst(x.created_at).slice(0, 10)}</button>)}
          </div>}
        </div>
        <div style={box}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>결재 이력</div>
          <table style={{ fontSize: 'var(--fs-1)', width: '100%' }}><tbody>
            {v.approval_log.map((a) => <tr key={a.seq}><td>{a.seq}</td><td>{a.kind}</td><td>{a.name} <span style={{ color: 'var(--ink-3)' }}>({a.dept})</span></td><td>{a.status}</td><td style={{ whiteSpace: 'nowrap' }}>{kst(a.at)}</td></tr>)}
          </tbody></table>
        </div>
        <div style={box}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>첨부 원본 {atts.length}개</div>
          {!atts.length && <div style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>첨부가 없거나 아직 받지 못했습니다</div>}
          {atts.map((a) => <div key={a.id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-1)', padding: '2px 0' }}>
            <span style={{ flex: 1, wordBreak: 'break-all' }}>{a.mime?.startsWith('image/') ? '🖼️' : '📄'} {a.file_name} <span style={{ color: 'var(--ink-3)' }}>{fmtSize(a.size)}</span></span>
            <button className="btn-sm" onClick={() => openAtt(a, false)}>열기</button>
            <button className="btn-sm" onClick={() => openAtt(a, true)}>받기</button>
          </div>)}
        </div>
      </div>
      <div style={{ ...box, padding: 0, overflowX: 'auto' }}>
        <table className="tbl" style={{ width: '100%', fontSize: 'var(--fs-1)' }}>
          <thead><tr>
            <th>번호</th><th>지출일자</th><th>거래처</th><th>지출내역</th><th>계정(차변)</th><th>계정(대변)</th><th>거래전표</th>
            <th style={{ textAlign: 'right' }}>공급가액</th><th style={{ textAlign: 'right' }}>부가세</th><th style={{ textAlign: 'right' }}>합계</th><th>계좌정보</th>
          </tr></thead>
          <tbody>
            {v.lines.map((l) => <tr key={l.line_no}>
              <td>{l.line_no}</td><td style={{ whiteSpace: 'nowrap' }}>{l.spend_date}</td><td>{l.vendor}</td><td>{l.description}</td>
              <td>{l.debit_account}</td><td>{l.credit_account}</td><td style={{ whiteSpace: 'nowrap' }}>{l.inv_slip}</td>
              <td style={{ textAlign: 'right' }}>{won(l.supply)}</td><td style={{ textAlign: 'right' }}>{won(l.vat)}</td><td style={{ textAlign: 'right' }}>{won(l.total)}</td>
              <td style={{ color: 'var(--ink-3)' }}>{l.account_info === '빈계좌번호' ? '' : l.account_info}</td>
            </tr>)}
            <tr style={{ fontWeight: 700 }}><td colSpan={7}>합계 {v.lines.length}줄</td>
              <td style={{ textAlign: 'right' }}>{won(v.lines.reduce((s, l) => s + l.supply, 0))}</td>
              <td style={{ textAlign: 'right' }}>{won(v.lines.reduce((s, l) => s + l.vat, 0))}</td>
              <td style={{ textAlign: 'right' }}>{won(sum)}</td><td></td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
