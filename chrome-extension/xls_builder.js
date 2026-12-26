(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TaianXlsBuilder = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SECTOR_SIZE = 512;
  const FREE_SECT = 0xffffffff;
  const END_OF_CHAIN = 0xfffffffe;
  const FAT_SECT = 0xfffffffd;

  class ByteWriter {
    constructor() {
      this.chunks = [];
      this.length = 0;
    }
    u8(v) {
      this.chunks.push(Uint8Array.of(v & 0xff));
      this.length += 1;
    }
    u16(v) {
      this.chunks.push(Uint8Array.of(v & 0xff, (v >>> 8) & 0xff));
      this.length += 2;
    }
    u32(v) {
      const b = new Uint8Array(4);
      new DataView(b.buffer).setUint32(0, v >>> 0, true);
      this.chunks.push(b);
      this.length += 4;
    }
    bytes(arr) {
      const u = arr instanceof Uint8Array ? arr : new Uint8Array(arr);
      this.chunks.push(u);
      this.length += u.length;
    }
    zeros(n) {
      if (n <= 0) return;
      this.chunks.push(new Uint8Array(n));
      this.length += n;
    }
    record(type, payload) {
      const data = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
      this.u16(type);
      this.u16(data.length);
      this.bytes(data);
    }
    toUint8Array() {
      const out = new Uint8Array(this.length);
      let off = 0;
      for (const c of this.chunks) {
        out.set(c, off);
        off += c.length;
      }
      return out;
    }
  }

  function encodeUtf16Le(str) {
    const s = String(str);
    const out = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      out[i * 2] = code & 0xff;
      out[i * 2 + 1] = (code >>> 8) & 0xff;
    }
    return out;
  }

  function biffShortString(str) {
    const s = String(str);
    const w = new ByteWriter();
    w.u8(s.length);
    w.u8(0x01); // uncompressed UTF-16LE
    w.bytes(encodeUtf16Le(s));
    return w.toUint8Array();
  }

  function buildBiffFont(name, heightTwips, boldWeight) {
    const w = new ByteWriter();
    w.u16(heightTwips || 200); // 10pt
    w.u16(0x0000); // grbit
    w.u16(0x7fff); // icv (automatic)
    w.u16(boldWeight || 400); // bls
    w.u16(0x0000); // sss
    w.u8(0x00); // uls
    w.u8(0x00); // bFamily
    w.u8(0x86); // bCharSet (GB2312_CHARSET)
    w.u8(0x00); // reserved
    w.bytes(biffShortString(name || '宋体'));
    return w.toUint8Array();
  }

  function buildXfRecord(fontIdx, isStyle, hAlign) {
    const w = new ByteWriter();
    w.u16(fontIdx || 0); // ifnt
    w.u16(0x0000); // ifmt
    w.u16(isStyle ? 0xfff5 : 0x0001); // fStyle / parent XF 0
    w.u16((hAlign || 0x02) | (0x01 << 4)); // align: center/center
    w.u16(0x0000); // indent/rot
    w.u16(0x0000); // used attrs
    w.u32(0x00000000); // borders 1
    w.u32(0x00000000); // borders 2
    w.u16(0x20c0); // pattern/color (auto)
    return w.toUint8Array();
  }

  function buildSstRecords(strings) {
    // BIFF8 单条记录最大payload为 8224 字节，支持 CONTINUE (0x003C)
    const MAX_REC = 8224;
    const records = [];
    let cur = new ByteWriter();
    let isFirst = true;

    const flush = () => {
      records.push({ type: isFirst ? 0x00fc : 0x003c, data: cur.toUint8Array() });
      cur = new ByteWriter();
      isFirst = false;
    };

    cur.u32(strings.totalRefs);
    cur.u32(strings.list.length);

    for (let i = 0; i < strings.list.length; i++) {
      const s = strings.list[i];
      const strBytes = encodeUtf16Le(s);
      // 最少需要头部(3字节) + 1个字符(2字节) 避免拆在头部中间
      const minNeeded = 3 + (strBytes.length > 0 ? 2 : 0);
      if (cur.length + minNeeded > MAX_REC) {
        flush();
      }
      const header = new ByteWriter();
      header.u16(s.length);
      header.u8(0x01); // UTF-16LE
      let offset = 0;
      let firstChunk = true;

      while (offset < strBytes.length || (strBytes.length === 0 && firstChunk)) {
        const prefixLen = firstChunk ? 3 : 1; // CONTINUE 拆分字符串时需带 1 字节 option flags
        const avail = MAX_REC - cur.length - prefixLen;
        // 保证按偶数切分 UTF-16LE 字符
        let take = Math.min(strBytes.length - offset, Math.floor(avail / 2) * 2);
        if (strBytes.length === 0) take = 0;
        if (firstChunk) {
          cur.bytes(header.toUint8Array());
        } else {
          cur.u8(0x01); // UTF-16LE flag on continuation
        }
        if (take > 0) {
          cur.bytes(strBytes.subarray(offset, offset + take));
        }
        offset += take;
        firstChunk = false;
        if (offset < strBytes.length) {
          flush();
        }
      }
    }

    if (cur.length > 0 || isFirst) {
      flush();
    }
    return records;
  }

  function buildOle2Document(workbookBytes) {
    // 将 Workbook 流补齐至 >= 4096 字节且为 512 整数倍，避免 MiniStream
    const paddedSize = Math.max(4096, Math.ceil(workbookBytes.length / SECTOR_SIZE) * SECTOR_SIZE);
    const wbStream = new Uint8Array(paddedSize);
    wbStream.set(workbookBytes, 0);

    const wbSectors = paddedSize / SECTOR_SIZE;
    // 扇区布局:
    // Sector 0: FAT
    // Sector 1: Directory (Root Entry + Workbook)
    // Sector 2 .. 2+wbSectors-1: Workbook stream
    const totalSectors = 2 + wbSectors;
    // 当前实现支持单 FAT 扇区（最多 128 扇区 = 64KB，远超电梯附表需求）
    // 如超过 128 扇区，动态计算多个 FAT 扇区
    let fatSectors = 1;
    while (fatSectors * 128 < fatSectors + 1 + wbSectors) {
      fatSectors += 1;
    }
    const dirStartSector = fatSectors;
    const wbStartSector = fatSectors + 1;
    const finalTotalSectors = fatSectors + 1 + wbSectors;

    // 1. Header (512 bytes)
    const header = new Uint8Array(SECTOR_SIZE);
    const hv = new DataView(header.buffer);
    header.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0); // signature
    hv.setUint16(24, 0x003e, true); // minor version
    hv.setUint16(26, 0x0003, true); // major version 3 (512B sectors)
    hv.setUint16(28, 0xfffe, true); // little-endian
    hv.setUint16(30, 0x0009, true); // sector shift (512)
    hv.setUint16(32, 0x0006, true); // mini sector shift (64)
    hv.setUint32(44, fatSectors, true); // number of FAT sectors
    hv.setUint32(48, dirStartSector, true); // first directory sector
    hv.setUint32(56, 0x00001000, true); // mini stream cutoff (4096)
    hv.setUint32(60, END_OF_CHAIN, true); // first mini FAT sector
    hv.setUint32(64, 0, true); // number of mini FAT sectors
    hv.setUint32(68, END_OF_CHAIN, true); // first DIFAT sector
    hv.setUint32(72, 0, true); // number of DIFAT sectors

    for (let i = 0; i < 109; i++) {
      hv.setUint32(76 + i * 4, i < fatSectors ? i : FREE_SECT, true);
    }

    // 2. FAT sector(s)
    const fatTable = new Uint8Array(fatSectors * SECTOR_SIZE);
    const fv = new DataView(fatTable.buffer);
    for (let i = 0; i < fatSectors * 128; i++) {
      fv.setUint32(i * 4, FREE_SECT, true);
    }
    for (let i = 0; i < fatSectors; i++) {
      fv.setUint32(i * 4, FAT_SECT, true);
    }
    fv.setUint32(dirStartSector * 4, END_OF_CHAIN, true);
    for (let i = 0; i < wbSectors; i++) {
      const sec = wbStartSector + i;
      fv.setUint32(sec * 4, i === wbSectors - 1 ? END_OF_CHAIN : sec + 1, true);
    }

    // 3. Directory sector (4 entries * 128 bytes = 512 bytes)
    const dir = new Uint8Array(SECTOR_SIZE);
    const writeDirEntry = (entryIndex, name, type, color, leftSib, rightSib, child, startSec, size) => {
      const base = entryIndex * 128;
      const dv = new DataView(dir.buffer, base, 128);
      const nameBytes = encodeUtf16Le(name);
      dir.set(nameBytes, base);
      dv.setUint16(64, nameBytes.length + 2, true); // byte length incl null terminator
      dv.setUint8(66, type); // 5=root, 2=stream, 0=empty
      dv.setUint8(67, color); // 0=red, 1=black
      dv.setUint32(68, leftSib, true);
      dv.setUint32(72, rightSib, true);
      dv.setUint32(76, child, true);
      dv.setUint32(116, startSec, true);
      dv.setUint32(120, size, true);
    };

    writeDirEntry(0, 'Root Entry', 5, 1, FREE_SECT, FREE_SECT, 1, END_OF_CHAIN, 0);
    writeDirEntry(1, 'Workbook', 2, 1, FREE_SECT, FREE_SECT, FREE_SECT, wbStartSector, workbookBytes.length);
    writeDirEntry(2, '', 0, 0, FREE_SECT, FREE_SECT, FREE_SECT, 0, 0);
    writeDirEntry(3, '', 0, 0, FREE_SECT, FREE_SECT, FREE_SECT, 0, 0);

    // 4. Assemble all bytes
    const out = new Uint8Array((1 + finalTotalSectors) * SECTOR_SIZE);
    out.set(header, 0);
    out.set(fatTable, SECTOR_SIZE);
    out.set(dir, (1 + dirStartSector) * SECTOR_SIZE);
    out.set(wbStream, (1 + wbStartSector) * SECTOR_SIZE);
    return out;
  }

  function buildXlsUint8Array({ sheetName = 'Sheet1', rows = [], merges = [] } = {}) {
    // 1. 构建共享字符串表 SST
    const strMap = new Map();
    const strList = [];
    let totalRefs = 0;

    const internString = (val) => {
      const s = val === null || val === undefined ? '' : String(val);
      totalRefs += 1;
      if (strMap.has(s)) return strMap.get(s);
      const idx = strList.length;
      strMap.set(s, idx);
      strList.push(s);
      return idx;
    };

    let maxCol = 0;
    const cellIndices = rows.map((row) => {
      if (row.length > maxCol) maxCol = row.length;
      return row.map((cell) => internString(cell));
    });

    // 2. 构建 Workbook Globals 流（记录 BOUNDSHEET 偏移位置）
    const globals = new ByteWriter();
    // BOF (Workbook Globals)
    globals.record(0x0809, [
      0x00, 0x06, // BIFF8
      0x05, 0x00, // Workbook globals
      0xbb, 0x0d, 0xcc, 0x07, // build id/year
      0x00, 0x00, 0x00, 0x00,
      0x06, 0x00, 0x00, 0x00
    ]);
    // CODEPAGE (UTF-16 / 1200)
    globals.record(0x0042, [0xb0, 0x04]);
    // WINDOW1
    globals.record(0x003d, [
      0xe0, 0x01, 0x5a, 0x00, 0x38, 0x38, 0x16, 0x20,
      0x38, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00,
      0x58, 0x02
    ]);
    // 4 default FONT records
    for (let i = 0; i < 4; i++) {
      globals.record(0x0031, buildBiffFont('宋体', 200, i === 1 ? 700 : 400));
    }
    // 16 XF records (0..14 style, 15 default cell)
    for (let i = 0; i < 15; i++) {
      globals.record(0x00e0, buildXfRecord(0, true, 0x02));
    }
    globals.record(0x00e0, buildXfRecord(0, false, 0x02));
    // STYLE (Built-in Normal)
    globals.record(0x0293, [0x00, 0x80, 0x00, 0xff]);

    // BOUNDSHEET (placeholder for lbPlyPos)
    const boundsheetPayload = new ByteWriter();
    boundsheetPayload.u32(0); // placeholder
    boundsheetPayload.u8(0x00); // visible
    boundsheetPayload.u8(0x00); // worksheet
    boundsheetPayload.bytes(biffShortString(sheetName));
    const boundsheetPosOffset = globals.length + 4; // skip 2B type + 2B len
    globals.record(0x0085, boundsheetPayload.toUint8Array());

    // SST + CONTINUE
    const sstRecords = buildSstRecords({ totalRefs, list: strList });
    for (const r of sstRecords) {
      globals.record(r.type, r.data);
    }

    // EOF (Workbook Globals)
    globals.record(0x000a, []);

    const globalsBytes = globals.toUint8Array();
    const sheetStartOffset = globalsBytes.length;

    // 回填 BOUNDSHEET 的 Worksheet BOF 偏移
    new DataView(globalsBytes.buffer, globalsBytes.byteOffset, globalsBytes.byteLength)
      .setUint32(boundsheetPosOffset, sheetStartOffset, true);

    // 3. 构建 Worksheet 流
    const sheet = new ByteWriter();
    // BOF (Worksheet)
    sheet.record(0x0809, [
      0x00, 0x06, // BIFF8
      0x10, 0x00, // Worksheet
      0xbb, 0x0d, 0xcc, 0x07,
      0x00, 0x00, 0x00, 0x00,
      0x06, 0x00, 0x00, 0x00
    ]);

    // DIMENSIONS (0x0200)
    const dim = new ByteWriter();
    dim.u32(0);
    dim.u32(rows.length);
    dim.u16(0);
    dim.u16(maxCol);
    dim.u16(0);
    sheet.record(0x0200, dim.toUint8Array());

    // LABELSST (0x00FD) for each cell
    for (let r = 0; r < cellIndices.length; r++) {
      const row = cellIndices[r];
      for (let c = 0; c < row.length; c++) {
        const cell = new ByteWriter();
        cell.u16(r);
        cell.u16(c);
        cell.u16(15); // default cell XF index
        cell.u32(row[c]);
        sheet.record(0x00fd, cell.toUint8Array());
      }
    }

    // MERGEDCELLS (0x00E5)
    if (Array.isArray(merges) && merges.length > 0) {
      const mc = new ByteWriter();
      mc.u16(merges.length);
      for (const m of merges) {
        mc.u16(m.r1);
        mc.u16(m.r2);
        mc.u16(m.c1);
        mc.u16(m.c2);
      }
      sheet.record(0x00e5, mc.toUint8Array());
    }

    // EOF (Worksheet)
    sheet.record(0x000a, []);

    const sheetBytes = sheet.toUint8Array();
    const workbookBytes = new Uint8Array(globalsBytes.length + sheetBytes.length);
    workbookBytes.set(globalsBytes, 0);
    workbookBytes.set(sheetBytes, globalsBytes.length);

    return buildOle2Document(workbookBytes);
  }

  function buildAppendix1Xls(dataRows) {
    const headerRow1 = [
      '层轿门',
      'A1.2.7.2', '', '', '', '',
      'A1.2.7.5',
      'A1.2.7.6',
      'A1.2.7.7',
      'A1.2.7.8', ''
    ];
    const headerRow2 = [
      '',
      '门扇之间',
      '门扇与立柱',
      '门扇与地坎',
      '门扇与门楣',
      '不利点间隙',
      '门的运行和导向',
      '自动关闭层门装置',
      '紧急开锁装置',
      '门的闭合',
      '门的锁紧'
    ];
    const merges = [
      { r1: 0, r2: 1, c1: 0, c2: 0 }, // A1:A2
      { r1: 0, r2: 0, c1: 1, c2: 5 }, // B1:F1
      { r1: 0, r2: 0, c1: 9, c2: 10 } // J1:K1
    ];
    return buildXlsUint8Array({
      sheetName: '附表一',
      rows: [headerRow1, headerRow2].concat(dataRows || []),
      merges
    });
  }

  function buildAppendix2Xls(dataRows) {
    const headerRow = ['层站', 'A1.2.7.8 啮合深度'];
    return buildXlsUint8Array({
      sheetName: '附表二',
      rows: [headerRow].concat(dataRows || []),
      merges: []
    });
  }

  function toTsv(rows) {
    return (rows || []).map((r) => r.map((c) => String(c ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
  }

  return {
    buildXlsUint8Array,
    buildAppendix1Xls,
    buildAppendix2Xls,
    toTsv
  };
});
