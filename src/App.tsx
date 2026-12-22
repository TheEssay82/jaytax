import { AuthPreview, AuthProvider, useAuth } from './context/AuthContext';
import Login from './components/Login';
import AppShell from './components/AppShell';
import MfaGate from './components/MfaGate';
import SharedConsult from './components/SharedConsult';
import EssayAdmin from './components/essay/EssayAdmin';
import { useNumericPlusKey } from './lib/useNumericPlusKey';
import Ifrs18Page from './components/ifrs18/Ifrs18Page';
import ClientUserHome from './components/ifrs18/ClientUserHome';
import { ifrs18KeyFromPath } from './lib/ifrs18';
import PaPage from './components/pa/PaPage';
import { paKeyFromPath } from './lib/paRequest';

function Gate() {
  useNumericPlusKey(); // 전역: 금액칸에서 '+' → '000'
  const { session, loading, role, profileReady, profileError, signOut } = useAuth();
  // 계정 등급(프로필)을 다 읽기 전에는 화면을 고르지 않는다 — 기본값(기장팀원)으로 직원 화면이 잠깐이라도
  // 그려지면 회사 담당자(넵튠이용자)가 직원 메뉴를 보게 된다.
  if (loading || (session && !profileReady)) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-3)' }}>
        불러오는 중…
      </div>
    );
  }
  if (!session) return <Login />;
  if (profileError) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <div className="card" style={{ maxWidth: 420, textAlign: 'center' }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>계정 정보를 읽지 못했습니다</div>
          <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)', marginBottom: 10 }}>잠시 뒤 새로고침해 주세요. 계속되면 담당자에게 알려 주세요.</div>
          <button className="btn-p" onClick={() => location.reload()}>새로고침</button>{' '}
          <button className="btn-sm" onClick={() => void signOut()}>로그아웃</button>
        </div>
      </div>
    );
  }
  // 넵튠이용자는 본 앱(메뉴)을 보지 않는다 — 자기 회사 1118 화면 · 결산지원 방만(2026-11-09 · 12-20).
  return <MfaGate>{role === 'client_user' ? <ClientUserHome /> : <AppShell />}</MfaGate>;
}

/** 습작 열람이 끝났음을 알리는 한 장. 작품·평가는 건드리지 않는다. */
function EssayClosed() {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f6f1e7', color: '#4a4237', fontFamily: 'inherit' }}>
      <div style={{ textAlign: 'center', lineHeight: 1.9, padding: 24 }}>
        <div style={{ fontSize: 20, letterSpacing: '0.06em' }}>습작 읽기를 마쳤습니다</div>
        <div style={{ fontSize: 14, color: '#8a8073', marginTop: 6 }}>읽어 주시고 순위를 매겨 주신 분들께 감사드립니다.</div>
      </div>
    </div>
  );
}

/** 회사 전용 1118 월결산 주소(/kifrs1118_<회사키>) — 로그인 · 2단계 인증은 본 앱과 같고, 그 화면 하나만 보인다. */
function Ifrs18Gate({ clientKey }: { clientKey: string }) {
  const { session, loading, profileReady, role } = useAuth();
  if (loading || (session && !profileReady)) {
    return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-3)' }}>불러오는 중…</div>;
  }
  if (!session) return <Login />;
  // 회사 계정은 한 화면(대분류 1118호 · PA)으로 — 2026-12-22.
  return <MfaGate>{role === 'client_user' ? <ClientUserHome initial={{ kind: '1118', key: clientKey }} /> : <Ifrs18Page clientKey={clientKey} />}</MfaGate>;
}

/** 결산지원 방 회사 주소(/pa_<방키>) — 로그인 · 2단계 인증은 본 앱과 같고, 그 방 하나만 보인다. 회사 담당자는 인증 등록이 필수. */
function PaGate({ roomKey }: { roomKey: string }) {
  const { session, loading, profileReady, role } = useAuth();
  if (loading || (session && !profileReady)) {
    return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-3)' }}>불러오는 중…</div>;
  }
  if (!session) return <Login />;
  // 대표님 「👁 회사 화면으로 보기」 — /pa_<방키>?preview=client(2026-12-22). 쓰기 막힌 회사 화면.
  if (role === 'superuser' && new URLSearchParams(window.location.search).get('preview') === 'client') {
    return <MfaGate><AuthPreview><ClientUserHome initial={{ kind: 'pa', key: roomKey }} preview={{ roomKey }} /></AuthPreview></MfaGate>;
  }
  return <MfaGate>{role === 'client_user' ? <ClientUserHome initial={{ kind: 'pa', key: roomKey }} /> : <PaPage roomKey={roomKey} />}</MfaGate>;
}

/** 습작 관리: 로그인은 필요하지만 좌측 메뉴에는 노출하지 않는 숨김 URL(/essay/admin). */
function EssayAdminGate() {
  const { session, loading } = useAuth();
  if (loading) {
    return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-3)' }}>불러오는 중…</div>;
  }
  return session ? <MfaGate><EssayAdmin /></MfaGate> : <Login />;
}

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '');

  // 외부 공유 페이지: 인증 게이트 앞에서 분기(비로그인 열람). 나머지는 로그인 후 앱.
  const share = window.location.pathname.match(/^\/share\/consult\/([\w-]+)$/);
  if (share) return <SharedConsult token={share[1]} />;

  // 습작(에세이) — 2026-09-18 열람을 닫았다(기고 마감). 주소를 아는 사람에게는 닫힘 안내만 보이고,
  // 통계는 관리(/essay/admin, 로그인 + 최고관리자)에서만 본다. 완전 제거는 마이그레이션 0065 롤백 참고.
  if (path === '/essay' || path === '/e') return <EssayClosed />;
  if (path === '/essay/admin') {
    return (
      <AuthProvider>
        <EssayAdminGate />
      </AuthProvider>
    );
  }

  const k1118 = ifrs18KeyFromPath(path);
  if (k1118) {
    return (
      <AuthProvider>
        <Ifrs18Gate clientKey={k1118} />
      </AuthProvider>
    );
  }

  const pa = paKeyFromPath(path);
  if (pa) {
    return (
      <AuthProvider>
        <PaGate roomKey={pa} />
      </AuthProvider>
    );
  }

  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}
