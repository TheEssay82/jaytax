// 회사 화면 — 넵튠이용자(client_user) 가 어느 주소로 들어오든(첫 화면 · /kifrs1118_<회사키> · /pa_<방키>) 이 한 화면.
// 대분류 탭 「📐 1118호」 · 「📦 결산지원(PA)」, PA 안에 방마다 작은 탭(별도 · 연결)(대표님 2026-12-22).
// 고른 탭은 주소에 남긴다(새로고침 · 알림 메일의 방 주소가 그 탭을 연다). 본 앱 메뉴는 보이지 않는다.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { listIfrs18Clients } from '../../lib/ifrs18Api';
import { listPaRooms, myPaAccessKeys, paPreviewKeys, type PaRoom } from '../../lib/paApi';
import MfaModal from '../MfaModal';
import NotificationBell from '../NotificationBell';
import Ifrs18Page from './Ifrs18Page';
import PaPage from '../pa/PaPage';

type Kind = '1118' | 'pa';
interface Dest { kind: Kind; key: string; label: string; href: string; group?: string }

/** 방 열쇠 끝(-sep · -con)으로 별도 · 연결 — 2단계 인증 전엔 방 이름을 못 읽어서. */
const scopeOfKey = (k: string) => (/-sep$/.test(k) ? '별도' : /-con$/.test(k) ? '연결' : k);

/** preview — 대표님 「회사 화면으로 보기」(AuthPreview 안에서): 그 방에 연결된 회사 계정이 보는 목록 · 쓰기 막힘 · 주소 안 바꿈. */
export default function ClientUserHome({ initial, preview }: { initial?: { kind: Kind; key: string }; preview?: { roomKey: string } }) {
  const { signOut, profileName } = useAuth();
  const [noMfa, setNoMfa] = useState(false);
  const [mfaOpen, setMfaOpen] = useState(false);
  const [dests, setDests] = useState<Dest[] | null>(null);
  const [cur, setCur] = useState<{ kind: Kind; key: string } | null>(initial ?? null);
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    let [k18, paKeys, paRooms] = await Promise.all([
      listIfrs18Clients().catch(() => []),
      preview ? Promise.resolve([] as string[]) : myPaAccessKeys().catch(() => [] as string[]),
      listPaRooms().catch(() => [] as PaRoom[]),   // 2단계 인증 전에는 빈 목록 — 열쇠로 이름을 짐작
    ]);
    if (preview) {
      const keys = await paPreviewKeys(preview.roomKey, paRooms).catch(() => ({ pa: [preview.roomKey], k18: [] as string[] }));
      paKeys = keys.pa;
      k18 = k18.filter((r) => keys.k18.includes(r.key));
    }
    const rooms = paKeys.map((k) => ({ k, r: paRooms.find((x) => x.key === k) }));
    // 한 회사 · 한 기간이면 「별도 · 연결」만, 여럿이면 회사 · 기간까지.
    const sameGroup = new Set(rooms.map(({ k, r }) => (r ? `${r.name}|${r.fy}|${r.period}` : k.replace(/-(sep|con)$/, '')))).size <= 1;
    const pa: Dest[] = rooms
      .sort((a, b) => (a.r?.scope ?? scopeOfKey(a.k)).localeCompare(b.r?.scope ?? scopeOfKey(b.k)) || a.k.localeCompare(b.k))
      .map(({ k, r }) => ({
        kind: 'pa', key: k, href: `/pa_${k}`, group: sameGroup && r ? `${r.name} · FY${r.fy} ${r.period}` : undefined,
        label: r ? (sameGroup ? r.scope : `${r.name} FY${r.fy} ${r.period} · ${r.scope}`) : (sameGroup ? scopeOfKey(k) : k),
      }));
    const i18: Dest[] = k18.map((r) => ({ kind: '1118', key: r.key, label: r.name, href: `/kifrs1118_${r.key}` }));
    setDests([...i18, ...pa]);
  }, [preview]);
  useEffect(() => { void load(); }, [load]);

  // 고른 것이 없거나 내 것이 아니면 첫 것으로.
  const sel = useMemo(() => {
    if (!dests?.length) return null;
    return dests.find((d) => d.kind === cur?.kind && d.key === cur?.key)
      ?? dests.find((d) => d.kind === cur?.kind)
      ?? dests[0];
  }, [dests, cur]);
  useEffect(() => { if (!preview && sel && window.location.pathname !== sel.href) history.replaceState(null, '', sel.href); }, [sel, preview]);

  const has18 = !!dests?.some((d) => d.kind === '1118');
  const hasPa = !!dests?.some((d) => d.kind === 'pa');
  const subs = dests?.filter((d) => d.kind === sel?.kind) ?? [];
  const go = (kind: Kind, key?: string) => setCur({ kind, key: key ?? dests?.find((d) => d.kind === kind)?.key ?? '' });

  const bigTab = (kind: Kind, text: string) => (
    <button key={kind} onClick={() => go(kind)}
      style={{ padding: '8px 18px', border: 'none', borderBottom: sel?.kind === kind ? '3px solid var(--navy)' : '3px solid transparent',
        background: 'none', fontWeight: sel?.kind === kind ? 700 : 500, fontSize: 'var(--fs-2)', cursor: 'pointer', color: 'inherit' }}>
      {text}
    </button>
  );

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg, #F8FAFC)' }}>
      {preview && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '6px 20px', background: '#FEF3C7', borderBottom: '1px solid #FCD34D', fontSize: 'var(--fs-1)' }}>
          <b>👁 미리보기 — 회사 담당자가 보는 화면입니다.</b>
          <span>쓰기 · 올리기는 막혀 있고, 알림 종은 숨겼습니다.</span>
          <button className={noMfa ? 'btn-p' : 'btn-sm'} onClick={() => setNoMfa((v) => !v)}>🔐 2단계 인증 전 화면{noMfa ? ' (보는 중)' : ''}</button>
          <button className="btn-sm" onClick={() => setMfaOpen(true)}>🔐 인증 등록 창 미리보기</button>
          <button className="btn-sm" style={{ marginLeft: 'auto' }} onClick={() => window.close()}>미리보기 닫기</button>
        </div>
      )}
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 20px', background: 'var(--navy)', color: '#fff' }}>
        <b>인덕회계법인 · jaytax</b>
        <span style={{ marginLeft: 'auto' }}>{!preview && <NotificationBell onNavigate={() => setTick((t) => t + 1)} />}</span>
        <span style={{ fontSize: 'var(--fs-1)' }}>{profileName}</span>
        <button className="btn-sm" disabled={!!preview} onClick={() => { void signOut(); }}>로그아웃</button>
      </header>
      {mfaOpen && <MfaModal preview sharedNote onClose={() => setMfaOpen(false)} />}
      {dests === null ? <div style={{ padding: 40, textAlign: 'center', color: 'var(--ink-3)' }}>불러오는 중…</div>
        : !sel ? (
          <div className="card" style={{ maxWidth: 480, margin: '40px auto', color: 'var(--ink-3)' }}>연결된 화면이 없습니다. 인덕회계법인에 연결을 요청해 주세요.</div>
        ) : (
          <>
            <nav style={{ display: 'flex', gap: 4, padding: '0 20px', background: '#fff', borderBottom: '1px solid var(--line)' }}>
              {has18 && bigTab('1118', '📐 1118호')}
              {hasPa && bigTab('pa', '📦 결산지원(PA)')}
            </nav>
            <main style={{ maxWidth: 1280, margin: '0 auto', padding: 16 }}>
              {(subs.length > 1 || sel.group) && (
                <div style={{ display: 'flex', gap: 6, marginBottom: 12, alignItems: 'center' }}>
                  {sel.group && <b style={{ marginRight: 6 }}>{sel.group}</b>}
                  {subs.length > 1 && subs.map((d) => (
                    <button key={d.key} className={d.key === sel.key ? 'btn-p' : 'btn-sm'} onClick={() => go(d.kind, d.key)}>{d.label}</button>
                  ))}
                </div>
              )}
              {sel.kind === '1118'
                ? <Ifrs18Page key={sel.key} clientKey={sel.key} bare />
                : <PaPage key={sel.key} roomKey={sel.key} bare reloadSignal={tick} onAuthChanged={() => void load()} previewNoMfa={!!preview && noMfa} />}
            </main>
          </>
        )}
    </div>
  );
}
