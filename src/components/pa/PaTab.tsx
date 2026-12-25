// 감사업무관리 › 고객사 › 📦 결산지원 방 — 인덕 직원 화면(설계: docs/결산지원방/설계.md).
// 인덕이 결산 지원(PA)을 하는 회사와 자료를 주고받는 방. 감사 업무가 아니다 — 화면에 「감사인」을 쓰지 않는다.
// 방 = 회사 × 사업연도 × 기간 × 별도/연결. ① 요청자료 · ② 진행 현황(정산표 · DSD 판).
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { listEntityIndex, type EntityIndexRow } from '../../lib/bizRegistryApi';
import EntityPicker from '../advisory/EntityPicker';
import { PA_PERIODS, PA_SCOPES, PA_KEY_RE, paSuggestKey, parseNotifyEmails, type PaPeriod, type PaScope } from '../../lib/paRequest';
import {
  listPaRooms, createPaRoom, updatePaRoom, listClientUsers, listPaAccess, grantPaAccess, revokePaAccess, listPaCpas, resetPaClientMfa, listPaMfaResets, type PaMfaReset,
  type PaRoom, type PaClientUser,
} from '../../lib/paApi';
import PaRoomViews from './PaRoomViews';

const LS = 'pa.room';

export default function PaTab() {
  const { readonly } = useAuth();
  const [rooms, setRooms] = useState<PaRoom[] | null>(null);
  const [sel, setSel] = useState<string>(() => localStorage.getItem(LS) ?? '');
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = async (pick?: string) => {
    try {
      const r = await listPaRooms();
      setRooms(r);
      const want = pick ?? sel;
      const k = r.some((x) => x.key === want) ? want : (r.find((x) => x.status === '진행') ?? r[0])?.key ?? '';
      setSel(k);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setRooms([]); }
  };
  useEffect(() => { void load(); }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (sel) localStorage.setItem(LS, sel); }, [sel]);

  const room = rooms?.find((r) => r.key === sel) ?? null;

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <b style={{ color: 'var(--navy)' }}>📦 결산지원 방</b>
          <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>결산 지원(PA) 회사와 요청자료를 주고받습니다. 회사 담당자는 2단계 인증을 거쳐 자기 방만 봅니다.</span>
          {!readonly && <button className="btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setCreating((v) => !v)}>{creating ? '닫기' : '＋ 방 만들기'}</button>}
        </div>
        {err && <div style={{ color: '#DC2626', fontSize: 'var(--fs-1)' }}>{err}</div>}
        {rooms && rooms.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {rooms.map((r) => (
              <button key={r.key} className={r.key === sel ? 'btn-p' : 'btn-sm'} onClick={() => setSel(r.key)} style={{ opacity: r.status === '닫힘' ? 0.6 : 1 }}>
                {r.name} · FY{r.fy} {r.period} · {r.scope}{r.status === '닫힘' ? ' (닫힘)' : ''}
              </button>
            ))}
          </div>
        )}
        {rooms && rooms.length === 0 && !creating && <div style={{ color: 'var(--ink-3)', marginTop: 8 }}>아직 방이 없습니다. 「＋ 방 만들기」로 시작하세요.</div>}
        {creating && <CreateRoom onDone={(k) => { setCreating(false); void load(k); }} />}
      </div>

      {room && <RoomHead room={room} onChanged={() => void load(room.key)} />}
      {room && <PaRoomViews key={room.key} room={room} staff />}
    </div>
  );
}

function CreateRoom({ onDone }: { onDone: (key: string) => void }) {
  const { user, role } = useAuth();
  const [ents, setEnts] = useState<EntityIndexRow[]>([]);
  const [cpas, setCpas] = useState<{ id: string; name: string }[]>([]);
  const [entityId, setEntityId] = useState('');
  const [name, setName] = useState('');
  const [fy, setFy] = useState(new Date().getFullYear());
  const [period, setPeriod] = useState<PaPeriod>('온기');
  const [scope, setScope] = useState<PaScope>('별도');
  const [slug, setSlug] = useState('');
  const [cpaId, setCpaId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    listEntityIndex().then(setEnts).catch(() => setEnts([]));
    listPaCpas().then((l) => { setCpas(l); if (user && (role === 'accountant' || role === 'superuser') && l.some((c) => c.id === user.id)) setCpaId(user.id); }).catch(() => setCpas([]));
  }, [user, role]);
  const ent = ents.find((e) => e.id === entityId);
  useEffect(() => { if (ent) setName(ent.display); }, [ent]);
  const key = useMemo(() => paSuggestKey(slug, fy, period, scope), [slug, fy, period, scope]);
  const ok = !!name.trim() && PA_KEY_RE.test(key) && !!slug.trim();

  async function save() {
    setBusy(true); setErr(null);
    try {
      await createPaRoom({ key, entityId: entityId || null, name: name.trim(), fy, period, scope, cpaId: cpaId || null, cpaName: cpas.find((c) => c.id === cpaId)?.name ?? null });
      onDone(key);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  const lab: React.CSSProperties = { display: 'grid', gap: 2, fontSize: 'var(--fs-1)' };
  return (
    <div style={{ marginTop: 10, padding: 10, border: '1px solid var(--rule)', borderRadius: 6, display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
      <label style={{ ...lab, gridColumn: 'span 2' }}>거래처
        <EntityPicker entities={ents} value={entityId} onChange={setEntityId} />
      </label>
      <label style={lab}>회사에 보이는 이름<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label style={lab}>사업연도<input type="number" value={fy} onChange={(e) => setFy(Number(e.target.value) || fy)} /></label>
      <label style={lab}>기간<select value={period} onChange={(e) => setPeriod(e.target.value as PaPeriod)}>{PA_PERIODS.map((p) => <option key={p}>{p}</option>)}</select></label>
      <label style={lab}>별도 / 연결<select value={scope} onChange={(e) => setScope(e.target.value as PaScope)}>{PA_SCOPES.map((p) => <option key={p}>{p}</option>)}</select></label>
      <label style={lab}>담당 회계사<select value={cpaId} onChange={(e) => setCpaId(e.target.value)}><option value="">(없음)</option>{cpas.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label style={lab}>주소에 쓸 영문 이름<input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="예: neptune" /></label>
      <div style={{ ...lab, gridColumn: '1 / -1' }}>
        <span>회사 주소: <code>/pa_{key}</code></span>
        {err && <span style={{ color: '#DC2626' }}>{err}</span>}
        <span><button className="btn-p" disabled={busy || !ok} onClick={() => void save()}>방 만들기</button></span>
      </div>
    </div>
  );
}

function RoomHead({ room, onChanged }: { room: PaRoom; onChanged: () => void }) {
  const { readonly, role } = useAuth();
  const [users, setUsers] = useState<PaClientUser[]>([]);
  const [linked, setLinked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [resets, setResets] = useState<PaMfaReset[]>([]);
  const [askReset, setAskReset] = useState<PaClientUser | null>(null);   // 카드 안 확인(창 띄우지 않음)
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const loadAccess = () => listPaAccess(room.key).then(setLinked).catch(() => setLinked([]));
  const loadResets = () => listPaMfaResets(room.key).then(setResets).catch(() => setResets([]));
  useEffect(() => { listClientUsers().then(setUsers).catch(() => setUsers([])); void loadAccess(); void loadResets(); }, [room.key]);  // eslint-disable-line react-hooks/exhaustive-deps
  const url = `${window.location.origin}/pa_${room.key}`;

  const act = async (f: () => Promise<void>) => {
    setBusy(true); setErr(null);
    try { await f(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  return (
    <div className="card" style={{ display: 'grid', gap: 6, fontSize: 'var(--fs-1)' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 'var(--fs-2)' }}>{room.name}</b>
        <span>FY{room.fy} · {room.period} · {room.scope}</span>
        <span>담당 회계사 {room.cpaName ?? '(없음)'}</span>
        <span style={{ color: room.status === '진행' ? '#15803D' : 'var(--ink-3)', fontWeight: 700 }}>{room.status}</span>
        <span style={{ marginLeft: 'auto' }}>
          회사 주소 <code>{url}</code>{' '}
          <button className="btn-sm" onClick={() => void navigator.clipboard?.writeText(url)}>복사</button>
          {role === 'superuser' && (
            <a className="btn-sm" style={{ marginLeft: 6, textDecoration: 'none' }} href={`/pa_${room.key}?preview=client`} target="_blank" rel="noreferrer"
              title="회사 담당자가 보는 화면을 새 탭으로 — 쓰기는 막힘, 2단계 인증 전 화면 · 등록 창도 미리 볼 수 있음">👁 회사 화면으로 보기</a>
          )}
          {!readonly && (
            <button className="btn-sm" disabled={busy} style={{ marginLeft: 6 }}
              onClick={() => { if (confirm(room.status === '진행' ? '방을 닫을까요? 회사는 보기만 됩니다.' : '방을 다시 열까요?')) void act(async () => { await updatePaRoom(room.key, { status: room.status === '진행' ? '닫힘' : '진행' }); onChanged(); }); }}>
              {room.status === '진행' ? '방 닫기' : '다시 열기'}
            </button>
          )}
        </span>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 700 }}>회사 계정</span>
        {users.length === 0 && <span style={{ color: 'var(--ink-3)' }}>등급 「넵튠이용자」(회사 담당자) 계정이 없습니다 — 사용자 관리에서 먼저 만듭니다.</span>}
        {users.map((u) => {
          const on = linked.includes(u.id);
          return (
            <label key={u.id} title={u.email} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              <input type="checkbox" checked={on} disabled={busy || readonly}
                onChange={() => void act(async () => { if (on) await revokePaAccess(room.key, u.id); else await grantPaAccess(room.key, u.id); await loadAccess(); })} />
              {u.name || u.email}
            </label>
          );
        })}
        <span style={{ color: 'var(--ink-3)' }}>— 연결된 계정은 2단계 인증을 거친 뒤 이 방만 봅니다.</span>
      </div>
      {linked.length > 0 && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700 }}>2단계 인증</span>
          {users.filter((u) => linked.includes(u.id)).map((u) => {
            const last = resets.find((r) => r.userId === u.id);
            return (
              <span key={u.id} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                {u.name || u.email}
                {!readonly && <button className="btn-sm" disabled={busy} onClick={() => { setResetMsg(null); setAskReset(u); }}>🔐 인증 초기화</button>}
                {last && <span style={{ color: 'var(--ink-3)' }}>(마지막 초기화 {new Date(last.at).toLocaleDateString('ko-KR')} · {last.byName ?? ''})</span>}
              </span>
            );
          })}
          <span style={{ color: 'var(--ink-3)' }}>— 계정을 쓸 사람이 늘거나 바뀌면 초기화한 뒤 모두 함께 새 QR 을 찍습니다.</span>
        </div>
      )}
      {askReset && (
        <div style={{ background: '#FEF3C7', border: '1px solid #FCD34D', borderRadius: 6, padding: 8 }}>
          <div>
            <b>「{askReset.name || askReset.email}」 계정의 2단계 인증을 초기화할까요?</b>
          </div>
          <div style={{ color: 'var(--ink-2)', marginTop: 2 }}>
            휴대폰 인증 앱 등록과 지금 로그인돼 있는 곳(휴대폰 · PC)이 모두 지워집니다. 비밀번호는 그대로입니다.
            다음 로그인 때 이 계정을 쓰실 분들이 <b>한자리에서 함께</b> 새 QR 을 찍어야 하니, 회사에 먼저 알려 주세요. 초기화 기록(누가 · 언제)이 남습니다.
          </div>
          <div style={{ marginTop: 6, display: 'flex', gap: 6 }}>
            <button className="btn-p" disabled={busy} onClick={() => void act(async () => {
              const u = askReset; const r = await resetPaClientMfa(room.key, u.id);
              setAskReset(null); await loadResets();
              setResetMsg(`「${u.name || u.email}」 초기화했습니다 — 인증 앱 등록 ${r.factors}개 · 로그인 ${r.sessions}곳을 지웠습니다.`);
            })}>초기화</button>
            <button className="btn-sm" disabled={busy} onClick={() => setAskReset(null)}>취소</button>
          </div>
        </div>
      )}
      {resetMsg && <div style={{ color: '#15803D' }}>{resetMsg}</div>}
      <MailRow room={room} readonly={readonly} onChanged={onChanged} />
      {err && <div style={{ color: '#DC2626' }}>{err}</div>}
    </div>
  );
}

/** 회사 담당자 알림 메일(0246 · 0248 · 0249) — 받는 사람 · 참조. 모았다가 대표님 결재(쏭비서 결재함) 뒤에만 한 통. */
function MailRow({ room, readonly, onChanged }: { room: PaRoom; readonly: boolean; onChanged: () => void }) {
  const savedTo = room.notifyEmails.join(', ');
  const savedCc = room.notifyCc.join(', ');
  const [to, setTo] = useState(savedTo);
  const [cc, setCc] = useState(savedCc);
  const [msg, setMsg] = useState<{ t: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setTo(savedTo); setCc(savedCc); setMsg(null); }, [room.key, savedTo, savedCc]);
  const save = async () => {
    const a = parseNotifyEmails(to), b = parseNotifyEmails(cc);
    const bad = [...a.bad, ...b.bad];
    if (bad.length) { setMsg({ t: `메일 주소가 아닙니다: ${bad.join(', ')}`, err: true }); return; }
    if (!a.emails.length && b.emails.length) { setMsg({ t: '받는 사람이 없으면 참조만으로는 보내지 않습니다 — 받는 사람을 넣어 주세요.', err: true }); return; }
    const toLow = new Set(a.emails.map((e) => e.toLowerCase()));
    const ccList = b.emails.filter((e) => !toLow.has(e.toLowerCase()));
    setBusy(true); setMsg(null);
    try {
      await updatePaRoom(room.key, { notifyEmails: a.emails, notifyCc: ccList });
      setMsg({ t: a.emails.length ? `저장했습니다 — 받는 사람 ${a.emails.length} · 참조 ${ccList.length}` : '비웠습니다 — 메일은 가지 않습니다.' });
      onChanged();
    } catch (e) { setMsg({ t: e instanceof Error ? e.message : String(e), err: true }); }
    finally { setBusy(false); }
  };
  const dirty = to.trim() !== savedTo || cc.trim() !== savedCc;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 8px', alignItems: 'center' }}>
      <span style={{ fontWeight: 700 }}>알림 메일 받는 사람</span>
      <input value={to} onChange={(e) => setTo(e.target.value)} disabled={readonly || busy}
        placeholder="회사 담당자 메일 — 비우면 메일 안 감" />
      <span style={{ fontWeight: 700, textAlign: 'right' }}>참조</span>
      <input value={cc} onChange={(e) => setCc(e.target.value)} disabled={readonly || busy}
        placeholder="여럿이면 쉼표 — 메일 프로그램의 「이름<주소>, …」를 그대로 붙여도 됩니다" />
      <span />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {!readonly && <button className="btn-sm" disabled={busy || !dirty} onClick={() => void save()}>저장</button>}
        {msg && <span style={{ color: msg.err ? '#DC2626' : '#15803D' }}>{msg.t}</span>}
        <span style={{ color: 'var(--ink-3)' }}>— 보완 요청 · 인덕 메모 · 공지를 받는 사람마다 모아 매일 11시 · 16시에 대표님께 결재를 올립니다(결재 전에 또 생기면 같은 건에 더함). 승인해야 「새 알림 n건 + 방 주소」 한 통이 인덕 웍스 메일로 나갑니다(내용 없음). 별도 · 연결 방에 받는 사람 · 참조를 똑같이 넣으면 한 통으로 합쳐집니다.</span>
      </div>
    </div>
  );
}
