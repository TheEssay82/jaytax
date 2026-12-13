#!/usr/bin/env node
/**
 * 월 마감 반자동 — 맥미니가 매일 「지난달 ERP 수집 차례인가」를 보고, 차례면 화면에 묻는다.
 *
 *   node scripts/erp/month-remind.mjs --install     매일 10시·15시에 도는 예약(launchd)을 건다
 *   node scripts/erp/month-remind.mjs --uninstall   예약을 뗀다
 *   node scripts/erp/month-remind.mjs               예약이 부르는 본체(차례가 아니면 조용히 끝)
 *   node scripts/erp/month-remind.mjs --now         날짜·「내일 다시」를 무시하고 지금 묻기(시험용)
 *   … --now --month 2026-12 --dry                    다른 달로, 앱 알림·상태·수집 없이 창만 띄워 보기
 *   node scripts/erp/month-remind.mjs --report 2026-12   month.sh 가 끝난 뒤 결과를 JAYTAX 알림으로
 *
 * 「차례」 = 오늘이 START_DAY(기본 12일 — ERP 월 결산 뒤) 이후이고, 지난달 원장이 JAYTAX 에
 *           두 팀(taxteam·감사team) 다 올라가 있지 않을 때. 앱 화면으로 올렸어도 올라간 것으로 본다.
 * 묻는 창: [지금 수집] → 터미널이 열려 month.sh(두 팀 수집 + JAYTAX 올리기)가 돈다.
 *          [내일 다시] → 오늘은 더 묻지 않는다. 아무도 안 누르면(55분) 15시에 다시 묻는다.
 * 2차 인증 때문에 로그인은 사람이 한다 — 이 스크립트는 비밀번호를 다루지 않는다.
 * 처음 묻는 날엔 JAYTAX 앱 알림(대표님)도 남긴다 — 밖에서 휴대폰으로 봐도 「맥미니가 기다린다」를 알게.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const START_DAY = Number(process.env.MONTH_CLOSE_START_DAY || 12);
const STATE_DIR = path.join(os.homedir(), 'Library', 'Application Support', 'jaytax-erp-remind');
const STATE = path.join(STATE_DIR, 'state.json');
const LABEL = 'kr.jaytax.month-close';
const PLIST = path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const TEAMS = [['taxteam', '기장팀'], ['감사team', '감사팀']];

const argv = process.argv.slice(2);
const has = (k) => argv.includes(`--${k}`);
const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null; };

const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
function prevMonth() { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
const DRY = has('dry');
const won = (n) => Math.round(Number(n) || 0).toLocaleString('ko-KR');

// ── Supabase(서비스 키, .env.local) ──
function env() {
  const out = {};
  for (const line of fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  if (!out.VITE_SUPABASE_URL || !out.SUPABASE_SECRET_KEY) throw new Error('.env.local 에 VITE_SUPABASE_URL·SUPABASE_SECRET_KEY 가 있어야 합니다.');
  return out;
}
async function rest(method, pathq, body) {
  const e = env();
  const r = await fetch(`${e.VITE_SUPABASE_URL}/rest/v1/${pathq}`, {
    method,
    headers: { apikey: e.SUPABASE_SECRET_KEY, Authorization: `Bearer ${e.SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`${method} ${pathq.split('?')[0]} → ${r.status} ${await r.text()}`);
  return method === 'GET' ? r.json() : null;
}
// biz_ar_upload = 미수금대장 올린 기록(팀·달마다 한 줄). 대장이 올라갔으면 그 달 마감을 올린 것으로 본다.
const uploads = (ym) => rest('GET', `biz_ar_upload?ym=eq.${ym}&select=team,row_count,billed_total,paid_total,balance_total,uploaded_at`);
async function notifyBoss(title, body) {
  if (DRY) return console.log(`(dry) 앱 알림: ${title}`);
  const bosses = await rest('GET', 'profiles?role=eq.superuser&select=id');
  for (const b of bosses) await rest('POST', 'notifications', { user_id: b.id, kind: 'erp_month_close', title, body, tab: 'receivable' });
}

// ── 상태(오늘 「내일 다시」를 눌렀는지, 이번 달 앱 알림을 남겼는지) ──
const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; } };
const writeState = (s) => { if (DRY) return; fs.mkdirSync(STATE_DIR, { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(s, null, 2)); };

function osa(script) {
  const r = spawnSync('osascript', ['-e', script], { encoding: 'utf8' });
  return (r.stdout || '') + (r.stderr || '');
}

// [지금 수집] — 터미널에서 month.sh 를 돌리는 .command 파일을 만들어 연다(터미널 자동 제어 권한이 필요 없다)
function launchCollect(ym) {
  const nodeDir = path.dirname(process.execPath);
  const file = path.join(STATE_DIR, `수집-${ym}.command`);
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(file, [
    '#!/bin/bash',
    `export PATH="${nodeDir}:/opt/homebrew/bin:/usr/local/bin:$PATH"`,
    `cd "${ROOT}" || exit 1`,
    'clear',
    `echo "■ ${ym}분 ERP 월 마감 — 크롬이 두 번 뜹니다."`,
    'echo "   ① 기장24팀: 1024 부서 계정으로 로그인(아이디 칸에 정우철 아이디가 차 있으면 지우고)"',
    'echo "   ② 감사팀:   정우철 계정으로 로그인"',
    'echo',
    `scripts/erp/month.sh ${ym}`,
    `node scripts/erp/month-remind.mjs --report ${ym}`,
    'echo',
    'read -n1 -p "끝났습니다. 위 「확인할 것」은 JAYTAX 화면에서 처리하세요. 아무 키나 누르면 닫습니다." _',
    '',
  ].join('\n'));
  fs.chmodSync(file, 0o755);
  execFileSync('open', ['-a', 'Terminal', file]);
}

async function check() {
  const ym = arg('month') || prevMonth();
  const day = new Date().getDate();
  const force = has('now');
  if (!force && day < START_DAY) return console.log(`${today()} — ${START_DAY}일 전이라 묻지 않습니다(${ym}분).`);

  const done = new Set((await uploads(ym)).map((u) => u.team));
  const missing = TEAMS.filter(([t]) => !done.has(t));
  if (!missing.length) return console.log(`${ym}분은 두 팀 다 올라가 있습니다.`);

  const st = readState();
  if (!force && st.snoozed === today()) return console.log('오늘은 「내일 다시」를 눌렀습니다.');

  if (st.notifiedYm !== ym) {
    await notifyBoss(`ERP 월 마감 — ${ym}분 수집 차례`,
      `맥미니 화면에 「지금 수집」 창이 떠 있습니다. 누르면 크롬이 두 번 뜹니다 — 기장24팀은 1024 부서 계정, 감사팀은 정우철 계정으로 로그인(2차 인증)만 하면 받고 JAYTAX 에 올리기까지 이어서 합니다. 아직 안 올라간 팀: ${missing.map(([, l]) => l).join('·')}`);
    writeState({ ...st, notifiedYm: ym });
  }

  const [y, m] = ym.split('-');
  const msg = `${Number(y)}년 ${Number(m)}월분 ERP 월 마감 차례입니다.\\n\\n` +
    `아직 JAYTAX 에 안 올라간 팀: ${missing.map(([, l]) => l).join(' · ')}\\n\\n` +
    `[지금 수집]을 누르면 터미널과 크롬이 뜹니다.\\n로그인(2차 인증)만 해 주시면 두 팀 받고 JAYTAX 에 올리기까지 이어서 합니다.\\n` +
    `  · 기장24팀 = 1024 부서 계정\\n  · 감사팀 = 정우철 계정`;
  const out = osa(`display dialog "${msg}" with title "JAYTAX 월 마감" buttons {"내일 다시", "지금 수집"} default button "지금 수집" with icon note giving up after 3300`);
  if (/button returned:지금 수집/.test(out) && !/gave up:true/.test(out)) {
    if (DRY) console.log('(dry) 지금 수집 — 터미널은 열지 않습니다.');
    else { launchCollect(ym); console.log('지금 수집 — 터미널을 열었습니다.'); }
  } else if (/button returned:내일 다시/.test(out)) {
    writeState({ ...readState(), snoozed: today() });
    console.log('내일 다시.');
  } else {
    console.log(`응답 없음 — 다음 예약 때 다시 묻습니다. (${out.trim()})`);
  }
}

async function report(ym) {
  const rows = await uploads(ym);
  const by = new Map(rows.map((u) => [u.team, u]));
  const lines = TEAMS.map(([t, l]) => {
    const u = by.get(t);
    return u ? `${l} ✓ 미수금대장 잔액 ${won(u.balance_total)}원 (${u.row_count}줄)` : `${l} ✗ 안 올라감`;
  });
  const ok = TEAMS.every(([t]) => by.has(t));
  const title = ok ? `ERP 월 마감 — ${ym}분 올리기 끝` : `ERP 월 마감 — ${ym}분 일부 안 올라감`;
  const body = lines.join('\n') + (ok ? '\n남은 것: 수금·미수금의 새 거래처 연결·제외, ERP 발행내역 대사의 차이.' : '\n맥미니 터미널 창의 메시지를 확인하세요.');
  await notifyBoss(title, body);
  console.log(`\n${title}\n${body}`);
}

function install() {
  const node = process.execPath;
  const log = path.join(STATE_DIR, 'remind.log');
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(PLIST), { recursive: true });
  const at = (h) => `<dict><key>Hour</key><integer>${h}</integer><key>Minute</key><integer>0</integer></dict>`;
  fs.writeFileSync(PLIST, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${node}</string><string>${path.join(ROOT, 'scripts/erp/month-remind.mjs')}</string></array>
  <key>WorkingDirectory</key><string>${ROOT}</string>
  <key>StartCalendarInterval</key><array>${at(10)}${at(15)}</array>
  <key>StandardOutPath</key><string>${log}</string>
  <key>StandardErrorPath</key><string>${log}</string>
</dict></plist>
`);
  const uid = process.getuid();
  spawnSync('launchctl', ['bootout', `gui/${uid}/${LABEL}`]);
  const r = spawnSync('launchctl', ['bootstrap', `gui/${uid}`, PLIST], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`launchctl bootstrap 실패: ${r.stderr}`);
  console.log(`예약을 걸었습니다 — 매일 10:00·15:00, ${START_DAY}일부터 지난달이 다 올라갈 때까지 묻습니다.\n  ${PLIST}\n  기록: ${log}`);
}
function uninstall() {
  spawnSync('launchctl', ['bootout', `gui/${process.getuid()}/${LABEL}`]);
  fs.rmSync(PLIST, { force: true });
  console.log('예약을 뗐습니다.');
}

try {
  console.log(`[${new Date().toLocaleString('ko-KR')}]`);
  if (has('install')) install();
  else if (has('uninstall')) uninstall();
  else if (has('report')) await report(arg('report') || prevMonth());
  else await check();
} catch (e) {
  console.error('오류:', e.message);
  process.exit(1);
}
