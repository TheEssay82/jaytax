// DSD(zip) 다시 묶기 — **바꾼 항목만 새로 적고, 나머지는 원본 바이트를 그대로 옮긴다.**
//
// 왜 fflate zipSync 를 쓰지 않나(2026-12-22 넵튠 FY2025 별도, DART 편집기 오류 0x0078):
// DART 편집기는 그림 이름을 CP949 바이트로, UTF-8 플래그(0x800) 없이 적는다. fflate unzipSync 는
// 플래그 없는 이름을 Latin-1 로 읽고(`¿î¿µ½ÇÅÂ…`), zipSync 는 그 글자를 UTF-8 로 다시 적으며
// 플래그를 켠다. 그러면 meta.xml·본문의 `<IMG filename="운영실태보고서.jpg"/>` 와 이름이 어긋나
// 편집기가 문서를 열지 못한다. 이름을 **문자열로 바꾸는 순간** 깨지므로, 이름·플래그·속성·시각·
// 압축 데이터를 바이트째 복사한다.
import { deflateSync, strToU8 } from 'fflate';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i += 1) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

export interface RepackOpts {
  /** 모든 항목의 외부속성을 이 값으로(편집기 값 0x81B40020) — 없으면 원본 그대로 */
  attrs?: number;
}

/**
 * 원본 zip 을 다시 묶는다. `replace` 의 이름(ASCII — contents.xml·meta.xml)인 항목만 새 내용으로
 * 압축해 넣고, 나머지 항목은 로컬 헤더·데이터를 **바이트 그대로** 옮긴다. 순서·이름 바이트·
 * 플래그·시각·외부속성·zip 주석도 원본 그대로. 원본에 없는 이름은 무시한다(새 항목은 만들지 않음).
 */
export function repackZip(src: Uint8Array, replace: Record<string, Uint8Array>, opts: RepackOpts = {}): Uint8Array {
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  let eocd = -1;
  for (let i = src.length - 22; i >= 0 && i > src.length - 65558; i -= 1) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('DSD(zip) 끝 표지를 찾지 못했습니다.');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const want = Object.entries(replace).map(([k, v]) => ({ name: strToU8(k), data: v }));

  const locals: Uint8Array[] = [];
  const cds: Uint8Array[] = [];
  let off = 0;
  for (let k = 0; k < n; k += 1) {
    if (p + 46 > src.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('DSD(zip) 목록이 손상되었습니다.');
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const cmtLen = dv.getUint16(p + 32, true);
    const cd = src.slice(p, p + 46 + nameLen + extraLen + cmtLen);
    const name = src.subarray(p + 46, p + 46 + nameLen);
    const flag = dv.getUint16(p + 8, true);
    const csize = dv.getUint32(p + 20, true);
    const lho = dv.getUint32(p + 42, true);
    p += cd.length;

    if (dv.getUint32(lho, true) !== 0x04034b50) throw new Error('DSD(zip) 항목 머리가 손상되었습니다.');
    const lNameLen = dv.getUint16(lho + 26, true);
    const lExtraLen = dv.getUint16(lho + 28, true);
    const lhLen = 30 + lNameLen + lExtraLen;
    const cv = new DataView(cd.buffer);

    const hit = want.find((w) => sameBytes(w.name, name));
    let local: Uint8Array;
    if (!hit) {
      // 그대로 — 데이터 뒤 데이터 서술자(flag 0x8)까지
      let end = lho + lhLen + csize;
      if (flag & 0x8) end += dv.getUint32(end, true) === 0x08074b50 ? 16 : 12;
      local = src.slice(lho, end);
    } else {
      const comp = deflateSync(hit.data, { level: 6 });
      const crc = crc32(hit.data);
      const lh = src.slice(lho, lho + lhLen);
      const lv = new DataView(lh.buffer);
      const nf = flag & ~0x8 & 0xffff;               // 크기를 머리에 적으니 데이터 서술자는 없앤다
      lv.setUint16(6, nf, true);
      lv.setUint16(8, 8, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, comp.length, true);
      lv.setUint32(22, hit.data.length, true);
      cv.setUint16(8, nf, true);
      cv.setUint16(10, 8, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, comp.length, true);
      cv.setUint32(24, hit.data.length, true);
      local = new Uint8Array(lh.length + comp.length);
      local.set(lh, 0);
      local.set(comp, lh.length);
    }
    cv.setUint32(42, off, true);
    if (opts.attrs != null) cv.setUint32(38, opts.attrs >>> 0, true);
    locals.push(local);
    cds.push(cd);
    off += local.length;
  }

  const tail = src.slice(eocd);                       // EOCD + zip 주석
  const cdLen = cds.reduce((s, c) => s + c.length, 0);
  const tv = new DataView(tail.buffer);
  tv.setUint32(12, cdLen, true);
  tv.setUint32(16, off, true);
  const out = new Uint8Array(off + cdLen + tail.length);
  let q = 0;
  for (const part of [...locals, ...cds, tail]) { out.set(part, q); q += part.length; }
  return out;
}
