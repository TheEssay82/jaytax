// 결산지원 방 한 칸 — ① 요청자료 · ② 진행 현황 (연결 방은 ③ 종속회사 패키지까지)을 고른다. 인덕 화면과 회사 화면이 같이 쓴다.
import { useState } from 'react';
import { downloadPaZip, type PaRoom } from '../../lib/paApi';
import PaRequestBoard from './PaRequestBoard';
import PaProgress from './PaProgress';
import PaPackages from './PaPackages';

type View = 'req' | 'prog' | 'pkg';
const LS = 'pa.view';

export default function PaRoomViews({ room, staff, reloadSignal = 0 }: { room: PaRoom; staff: boolean; reloadSignal?: number }) {
  const consol = room.scope === '연결';
  const [stored, setView] = useState<View>(() => { const v = localStorage.getItem(LS); return v === 'prog' || v === 'pkg' ? v : 'req'; });
  const view: View = stored === 'pkg' && !consol ? 'req' : stored;
  const pick = (v: View) => { setView(v); localStorage.setItem(LS, v); };
  // 회사 자료 전부 내려받기(인덕만) — 받은 압축을 Dropbox 900_PBC 에 푸는 것은 사람이 한다.
  const [zip, setZip] = useState<{ busy: boolean; msg: string; err?: boolean }>({ busy: false, msg: '' });
  const getZip = async () => {
    setZip({ busy: true, msg: '파일 모으는 중…' });
    try {
      const n = await downloadPaZip(room, (d, t) => setZip({ busy: true, msg: `파일 모으는 중… ${d} / ${t}` }));
      setZip({ busy: false, msg: n === 0 ? '회사가 올린 파일이 아직 없습니다.' : `${n}개 파일을 압축 하나로 받았습니다 — 900_PBC 에 풀어 주세요.` });
    } catch (e) {
      setZip({ busy: false, msg: e instanceof Error ? e.message : String(e), err: true });
    }
  };
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className={view === 'req' ? 'btn-p' : 'btn-sm'} onClick={() => pick('req')}>① 요청자료</button>
        <button className={view === 'prog' ? 'btn-p' : 'btn-sm'} onClick={() => pick('prog')}>② 진행 현황</button>
        {consol && <button className={view === 'pkg' ? 'btn-p' : 'btn-sm'} onClick={() => pick('pkg')}>③ 종속회사 패키지</button>}
        {staff && (
          <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 8, alignItems: 'center' }}>
            {zip.msg && <span style={{ fontSize: 'var(--fs-1)', color: zip.err ? '#DC2626' : 'var(--ink-3)' }}>{zip.msg}</span>}
            <button className="btn-sm" disabled={zip.busy} onClick={() => void getZip()}
              title={`회사가 올린 파일 전부를 요청 번호${consol ? ' · 패키지' : ''} 폴더로 묶어 압축 하나로 받습니다(인덕이 올린 파일은 빠짐).`}>
              📥 회사 자료 전체 내려받기
            </button>
          </span>
        )}
      </div>
      {view === 'req' ? <PaRequestBoard key={room.key} room={room} staff={staff} reloadSignal={reloadSignal} />
        : view === 'prog' ? <PaProgress key={room.key} room={room} staff={staff} reloadSignal={reloadSignal} />
          : <PaPackages key={room.key} room={room} staff={staff} reloadSignal={reloadSignal} />}
    </div>
  );
}
