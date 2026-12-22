// 회사 전용 주소 — /pa_<방키>. 결산지원 방 하나만 뜬다(다른 jaytax 메뉴는 없다).
// 상장사 공시 전 결산 자료라 회사 담당자는 **2단계 인증을 꼭** 거친다. 서버(0242)도 aal2 가 아니면
// 방을 한 줄도 내주지 않으므로, 여기서는 인증이 없으면 등록부터 안내한다.
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { assuranceLevel } from '../../lib/mfaApi';
import { listPaRooms, type PaRoom } from '../../lib/paApi';
import MfaModal from '../MfaModal';
import NotificationBell from '../NotificationBell';
import PaRoomViews from './PaRoomViews';

/** bare — 회사 화면(ClientUserHome) 탭 안에 넣을 때: 머리줄 · 바깥 틀 없이 본문만(종 · 로그아웃은 회사 화면 머리줄에). */
export default function PaPage({ roomKey, bare, reloadSignal, onAuthChanged, previewNoMfa }: { roomKey: string; bare?: boolean; reloadSignal?: number; onAuthChanged?: () => void; /** 미리보기 — 2단계 인증 전 화면을 보인다(등록 창도 가짜) */ previewNoMfa?: boolean }) {
  const { profileName, signOut, role } = useAuth();
  const staff = role !== 'client_user' && role !== 'external';
  const [aal, setAal] = useState<string | null | undefined>(undefined);
  const [room, setRoom] = useState<PaRoom | null | undefined>(undefined);
  const [mfa, setMfa] = useState(false);
  const [tick, setTick] = useState(0);

  const check = useCallback(async () => {
    const { current } = await assuranceLevel();
    setAal(current);
    if (staff || current === 'aal2') {
      const rooms = await listPaRooms().catch(() => []);
      setRoom(rooms.find((r) => r.key === roomKey) ?? null);
    }
  }, [roomKey, staff]);
  useEffect(() => { void check(); }, [check]);

  const needMfa = previewNoMfa || (!staff && aal !== undefined && aal !== 'aal2');
  const content = (
    <>
        {aal === undefined ? <div style={{ color: 'var(--ink-3)' }}>불러오는 중…</div>
          : needMfa ? (
            <div className="card" style={{ maxWidth: 520, margin: '40px auto' }}>
              <b>🔐 2단계 인증이 필요합니다</b>
              <p style={{ color: 'var(--ink-2)' }}>
                결산지원 방에는 공시 전 결산 자료가 오갑니다. 휴대폰 인증 앱(Google Authenticator 등)을 한 번 등록하면,
                다음부터는 로그인할 때 앱에 뜬 숫자 6자리만 넣으면 됩니다.
              </p>
              <p style={{ color: 'var(--ink-2)', background: '#FEF3C7', border: '1px solid #FCD34D', borderRadius: 6, padding: '8px 10px' }}>
                ⚠️ <b>이 계정을 여러 분이 함께 쓰신다면</b>, 등록 화면에 QR 코드가 떠 있는 동안 <b>쓰실 분들이 모두 함께</b> 각자 휴대폰 인증 앱으로
                같은 QR 을 찍어 주세요. 등록을 마치면 QR 은 다시 볼 수 없어, 나중에 다른 분을 더하려면 인덕회계법인에 인증 초기화를 요청한 뒤 모두 다시 등록해야 합니다.
              </p>
              <button className="btn-p" onClick={() => setMfa(true)}>2단계 인증 등록하기</button>
            </div>
          ) : room === undefined ? <div style={{ color: 'var(--ink-3)' }}>불러오는 중…</div>
            : room === null ? (
              <div className="card" style={{ maxWidth: 520, margin: '40px auto' }}>
                이 방을 볼 수 없습니다. 주소가 맞는지, 계정이 연결됐는지 인덕회계법인 담당 회계사에게 확인해 주세요.
              </div>
            ) : (
              <>
                <div className="card" style={{ marginBottom: 12, fontSize: 'var(--fs-1)', color: 'var(--ink-2)' }}>
                  {staff ? <>인덕 직원으로 회사 주소를 열었습니다 — 회사 담당자에게는 「내부 메모」 칸이 보이지 않습니다. 방 관리 · 회사 계정 연결은 감사업무 › 📦 결산지원 방에서 합니다.</> : <>
                  요청 건을 누르면 파일을 올리고 메모를 남길 수 있습니다. 파일을 올리면 「제출」이 되고, 인덕이 받은 것을 확인하면 「확인」이 됩니다.
                  해당 사항이 없는 요청은 「해당 없음」을 눌러 주세요.{room.cpaName && <> 담당 회계사: <b>{room.cpaName}</b></>}</>}
                </div>
                <PaRoomViews room={room} staff={staff} reloadSignal={tick + (reloadSignal ?? 0)} />
              </>
            )}
    </>
  );
  if (bare) return <>{content}{mfa && <MfaModal sharedNote={!staff} preview={previewNoMfa} onClose={() => { setMfa(false); void check(); onAuthChanged?.(); }} />}</>;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg, #F8FAFC)' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 20px', background: 'var(--navy)', color: '#fff' }}>
        <b>📦 결산지원 방</b>
        {room && <span>{room.name} · FY{room.fy} {room.period} · {room.scope}</span>}
        <span style={{ opacity: 0.75, fontSize: 'var(--fs-1)' }}>인덕회계법인 · jaytax</span>
        <span style={{ marginLeft: 'auto' }}><NotificationBell onNavigate={() => setTick((t) => t + 1)} /></span>
        <span style={{ fontSize: 'var(--fs-1)' }}>{profileName}</span>
        <button className="btn-sm" onClick={() => { void signOut(); }}>로그아웃</button>
      </header>
      <main style={{ maxWidth: 1280, margin: '0 auto', padding: 16 }}>
        {content}
      </main>
      {mfa && <MfaModal sharedNote={!staff} preview={previewNoMfa} onClose={() => { setMfa(false); void check(); onAuthChanged?.(); }} />}
    </div>
  );
}
