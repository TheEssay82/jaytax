// 넵튠이용자(client_user) 가 jaytax.co.kr 첫 화면으로 들어오면 본 앱(메뉴) 대신 자기 회사 화면으로 보낸다.
// 연결된 것이 하나면 바로 연다 — 1118 월결산(/kifrs1118_<회사키>) 또는 결산지원 방(/pa_<방키>).
// 둘 이상이면 고르는 화면을 보인다(결산지원 방 설계 §2, 2026-12-20).
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { listIfrs18Clients } from '../../lib/ifrs18Api';
import { listPaRooms, myPaAccessKeys } from '../../lib/paApi';
import Ifrs18Page from './Ifrs18Page';
import PaPage from '../pa/PaPage';

interface Dest { kind: '1118' | 'pa'; key: string; label: string; href: string }

export default function ClientUserHome() {
  const { signOut } = useAuth();
  const [dests, setDests] = useState<Dest[] | null>(null);
  useEffect(() => {
    void (async () => {
      const [k18, paKeys, paRooms] = await Promise.all([
        listIfrs18Clients().catch(() => []),
        myPaAccessKeys(),
        listPaRooms().catch(() => []),   // 2단계 인증 전에는 빈 목록 — 이름 대신 열쇠로 보인다
      ]);
      const pa = paKeys.map((k) => {
        const r = paRooms.find((x) => x.key === k);
        return { kind: 'pa' as const, key: k, label: r ? `📦 결산지원 방 — ${r.name} FY${r.fy} ${r.period} ${r.scope}` : `📦 결산지원 방 (${k})`, href: `/pa_${k}` };
      });
      setDests([...k18.map((r) => ({ kind: '1118' as const, key: r.key, label: `📐 K-IFRS 1118 월결산 — ${r.name}`, href: `/kifrs1118_${r.key}` })), ...pa]);
    })();
  }, []);
  useEffect(() => {
    if (dests?.length === 1) history.replaceState(null, '', dests[0].href);
  }, [dests]);
  if (dests === null) return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-3)' }}>불러오는 중…</div>;
  if (dests.length === 1) return dests[0].kind === 'pa' ? <PaPage roomKey={dests[0].key} /> : <Ifrs18Page clientKey={dests[0].key} />;
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
      <div className="card" style={{ minWidth: 360 }}>
        <b>인덕회계법인 · jaytax</b>
        {dests.length === 0
          ? <p style={{ color: 'var(--ink-3)' }}>연결된 화면이 없습니다. 인덕회계법인에 연결을 요청해 주세요.</p>
          : <ul style={{ lineHeight: 2 }}>{dests.map((d) => <li key={d.href}><a href={d.href}>{d.label}</a></li>)}</ul>}
        <button className="btn-sm" onClick={() => { void signOut(); }}>로그아웃</button>
      </div>
    </div>
  );
}
