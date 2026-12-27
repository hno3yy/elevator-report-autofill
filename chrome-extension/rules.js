(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TaianElevatorRules = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const OLD_INSTRUMENT_PRESET = '组编号：TG193游标卡尺,TJ59便携式测距仪,TD132对讲机,TG145钢卷尺,TG157钢直尺,TG169塞尺,TD122数字式钳形万用表。';
  const DEFAULT_INSTRUMENT_PRESET = '组编号：TG193游标卡尺,TJ59便携式测距仪,TD132对讲机,TG145钢卷尺,TG157钢直尺,TG169塞尺,TD122数字式钳形万用表,TG082温湿度计。';

  const DEFAULT_SWITCHES = {
    over15Years: false,
    needBrake125: false,
    node1_old95: false,
    node2_before2017: true,
    node3_before2024: true,
    machineRoom: 'with_room', // 'with_room' | 'mrl'
    emergencyOps: 'yes', // 'yes' | 'no' (仅有机房生效)
    handwheel: 'with_wheel', // 'with_wheel' | 'no_wheel' | 'no_electric' (仅有机房生效)
    suspensionType: 'wire_rope', // 'wire_rope' | 'belt'
    sheaveType: 'metal', // 'metal' | 'non_metal' | 'direct' (仅钢丝绳生效)
    bufferType: 'hydraulic', // 'hydraulic' | 'polyurethane' | 'spring'
    doorType: 'center', // 'center' | 'side'
    twoRopes: false,
    safetyWindow: false,
    safetyDoor: false,
    pitAccessible: false,
    drumBrake: false,
    nonMetalCounterweight: false,
    hasBypassOverride: false
  };

  const DEFAULT_APPENDIX_SETTINGS = {
    over15GapMode: 'number', // 'number' | 'check'
    passengerGapMin: 3.0,
    passengerGapMax: 5.0,
    freightGapMin: 4.0,
    freightGapMax: 7.0,
    centerGapMin: 25.0,
    centerGapMax: 35.0,
    sideGapMin: 18.0,
    sideGapMax: 25.0,
    lockDepthMin: 7.8,
    lockDepthMax: 8.5,
    floorLabelFormat: 'plain' // 'plain' ('1', '-2', '+1') | 'with_unit' ('1层')
  };

  const DASH_RULES = {
    notOver15Years: [
      '[JYJG-1.2.3.3-3]',
      '[JYJG-1.2.5.1-1]',
      '[JYJG-1.2.5.1-2-1]',
      '[JYJG-1.2.5.2-包-1]',
      '[JYJG-1.2.5.2-包-2]',
      '[JYJG-1.2.5.2-包-3]',
      '[JYJG-1.2.5.3]',
      '[JYJG-1.2.7.2-1]',
      '[JYJG-1.2.7.2-2]'
    ],
    noBrake125: [
      '[JYJG-1.3.12.2]'
    ],
    node1_old95: [
      '[JYJG-1.2.4.7-4]',
      '[JYJG-1.3.7-1]',
      '[JYJG-1.3.7-2]',
      '[JYJG-1.3.7-3]',
      '[JYJG-1.3.7-4]'
    ],
    node2_before2017_always: [
      '[JYJG-1.2.3.6]',
      '[JYJG-1.3.8-1]',
      '[JYJG-1.3.8-2]',
      '[JYJG-1.3.8-3]',
      '[JYJG-1.3.8-4]'
    ],
    node2_before2017_bypass: [
      '[JYJG-1.2.3.4-1]',
      '[JYJG-1.2.3.4-2]',
      '[JYJG-1.2.3.4-3]',
      '[JYJG-1.2.3.4-4]'
    ],
    node3_before2024: [
      '[JYJG-1.2.4.1]',
      '[JYJG-1.2.4.3-1]',
      '[JYJG-1.2.5.2-包-2]',
      '[JYJG-1.2.5.2-包-3]',
      '[JYJG-1.2.6.6-3]',
      '[JYJG-1.2.6.9]',
      '[JYJG-1.2.7.7-2]',
      '[JYJG-1.3.7-3]'
    ],
    nonMetalPulley_before2024: [
      '[JYJG-1.2.5.7-1]',
      '[JYJG-1.2.5.7-2]'
    ],
    machineRoom_with_room: [
      '[JYJG-1.2.3.10-1]'
    ],
    machineRoom_mrl: [
      '[JYJG-1.2.4.7-3]',
      '[JYJG-1.2.4.7-4]'
    ],
    noEmergencyOps: [
      '[JYJG-1.2.3.9-1]',
      '[JYJG-1.2.3.9-2]'
    ],
    handwheel_no_wheel: [
      '[JYJG-1.2.4.7-3]',
      '[JYJG-1.2.4.7-4]'
    ],
    handwheel_no_electric: [
      '[JYJG-1.2.4.7-4]'
    ],
    buffer_non_hydraulic: [
      '[JYJG-1.2.2.17-2]'
    ],
    suspension_wire_rope: [
      '[JYJG-1.2.5.2-包-1]',
      '[JYJG-1.2.5.2-包-2]',
      '[JYJG-1.2.5.2-包-3]'
    ],
    suspension_belt: [
      '[JYJG-1.2.5.1-1]',
      '[JYJG-1.2.5.1-2-1]',
      '[JYJG-1.2.5.7-1]',
      '[JYJG-1.2.5.7-2]',
      '[JYJG-1.2.5.7-3]',
      '[JYJG-1.2.5.7-4]'
    ],
    notTwoRopes: [
      '[JYJG-1.2.5.6]'
    ],
    noNonMetalPulley: [
      '[JYJG-1.2.5.7-1]',
      '[JYJG-1.2.5.7-2]',
      '[JYJG-1.2.5.7-3]',
      '[JYJG-1.2.5.7-4]'
    ],
    noSafetyWindow: [
      '[JYJG-1.2.6.3-3]'
    ],
    noSafetyDoor: [
      '[JYJG-1.2.6.4-3]'
    ],
    noPitAccessible: [
      '[JYJG-1.3.5-1]',
      '[JYJG-1.3.5-2]'
    ],
    notDrumBrake: [
      '[JYJG-1.2.4.3-3]'
    ],
    notNonMetalCounterweight: [
      '[JYJG-1.2.6.6-3]'
    ]
  };

  // TSG T7001-2023 已确认默认保持 "√" 的条款（供语义文档与测试断言）
  const ALWAYS_OK_DEFAULTS = {
    bufferTest: '[JYJG-1.3.6]', // 蓄能型/耗能型缓冲器试验均打勾
    balanceCoeff: '[JYJG-1.3.2]' // 定检平衡系数测试默认打勾
  };

  const APPENDIX1_COL_IDS = [
    'col_0', 'col_1', 'col_2', 'col_3', 'col_4', 'col_5',
    'col_6', 'col_7', 'col_8', 'col_9', 'col_10'
  ];

  const APPENDIX2_COL_IDS = ['col_0', 'col_1'];

  function parseMfgDate(str) {
    if (!str) return null;
    const text = String(str).trim();
    if (!text || text === '-' || text === '/') return null;

    let m = text.match(/(\d{4})\s*[年\-./]\s*(\d{1,2})(?:\s*[月\-./]\s*(\d{1,2}))?/);
    if (m) {
      const year = parseInt(m[1], 10);
      const month = Math.min(12, Math.max(1, parseInt(m[2], 10)));
      const day = m[3] ? Math.min(31, Math.max(1, parseInt(m[3], 10))) : null;
      if (year >= 1950 && year <= 2100) {
        return { year, month, day, hasMonth: true };
      }
    }

    m = text.match(/^(\d{4})(\d{2})(\d{2})?$/);
    if (m) {
      const year = parseInt(m[1], 10);
      const month = parseInt(m[2], 10);
      if (year >= 1950 && year <= 2100 && month >= 1 && month <= 12) {
        return { year, month, day: m[3] ? parseInt(m[3], 10) : null, hasMonth: true };
      }
    }

    m = text.match(/(\d{4})/);
    if (m) {
      const year = parseInt(m[1], 10);
      if (year >= 1950 && year <= 2100) {
        return { year, month: null, day: null, hasMonth: false };
      }
    }

    return null;
  }

  function isFreightDevice(deviceType) {
    return /货|杂物/.test(String(deviceType || ''));
  }

  function predictAgeSwitches(ageYears) {
    const n = Number(ageYears);
    if (!Number.isFinite(n) || n < 0) return null;
    const yr = Math.floor(n);
    return {
      over15Years: yr >= 15,
      needBrake125: yr >= 18 && (yr - 18) % 6 === 0
    };
  }

  function normalizeRatedLoad(raw) {
    const text = String(raw || '').trim();
    if (!text) return '';
    return text.replace(/^(.+?)(?:\s*kg){2,}$/i, '$1kg');
  }

  function predictFromPageInfo({ mfgDateStr, deviceType, referenceDate } = {}) {
    const ref = referenceDate instanceof Date ? referenceDate : (referenceDate ? new Date(referenceDate) : new Date());
    const refYear = ref.getFullYear();
    const refMonth = ref.getMonth() + 1;
    const parsed = parseMfgDate(mfgDateStr);
    const isFreight = isFreightDevice(deviceType);

    if (!parsed) {
      return {
        parsedMfg: null,
        ageYears: null,
        ageMonths: null,
        ageLabel: '未识别制造日期',
        isFreight,
        predictedSwitches: {
          over15Years: false,
          needBrake125: false,
          node1_old95: false,
          node2_before2017: false,
          node3_before2024: false
        }
      };
    }

    const yearDiff = refYear - parsed.year;
    let over15Years = false;
    let ageMonths = null;
    let ageYearsExact = yearDiff;

    if (parsed.hasMonth) {
      ageMonths = (refYear - parsed.year) * 12 + (refMonth - parsed.month);
      ageYearsExact = ageMonths >= 0 ? Math.floor(ageMonths / 12) : 0;
      over15Years = yearDiff > 15 || (yearDiff === 15 && refMonth >= parsed.month);
    } else {
      over15Years = yearDiff >= 15;
    }

    const needBrake125 = yearDiff >= 18 && (yearDiff - 18) % 6 === 0;
    const node1_old95 = parsed.year <= 2003;
    const node2_before2017 = parsed.hasMonth
      ? (parsed.year < 2017 || (parsed.year === 2017 && parsed.month < 10))
      : parsed.year < 2017;
    const node3_before2024 = parsed.hasMonth
      ? (parsed.year < 2024 || (parsed.year === 2024 && parsed.month < 4))
      : parsed.year < 2024;

    const ageLabel = parsed.hasMonth
      ? `${yearDiff}年 (满${ageYearsExact}周岁${over15Years ? '，超15年' : ''})`
      : `${yearDiff}年 (${over15Years ? '超15年' : '未超15年'})`;

    return {
      parsedMfg: parsed,
      ageYears: yearDiff,
      ageYearsExact,
      ageMonths,
      ageLabel,
      isFreight,
      predictedSwitches: {
        over15Years,
        needBrake125,
        node1_old95,
        node2_before2017,
        node3_before2024
      }
    };
  }

  function normalizeSwitches(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = {};

    Object.keys(DEFAULT_SWITCHES).forEach((k) => {
      if (src[k] !== undefined) out[k] = src[k];
    });

    // 兼容旧版 nonMetalPulley 布尔字段
    if (out.sheaveType === undefined && src.nonMetalPulley !== undefined) {
      out.sheaveType = src.nonMetalPulley ? 'non_metal' : 'metal';
    }
    return out;
  }

  function computeDashMetaList(switches) {
    const normalized = normalizeSwitches(switches);
    const s = Object.assign({}, DEFAULT_SWITCHES, normalized);
    const result = new Set();
    const add = (list) => {
      for (const item of list) result.add(item);
    };

    if (!s.over15Years) add(DASH_RULES.notOver15Years);
    if (!s.needBrake125) add(DASH_RULES.noBrake125);
    if (s.node1_old95) add(DASH_RULES.node1_old95);

    if (s.node2_before2017) {
      add(DASH_RULES.node2_before2017_always);
      if (!s.hasBypassOverride) {
        add(DASH_RULES.node2_before2017_bypass);
      }
    }

    if (s.node3_before2024) add(DASH_RULES.node3_before2024);

    if (s.machineRoom === 'with_room') {
      add(DASH_RULES.machineRoom_with_room);
      if (s.handwheel === 'no_wheel') add(DASH_RULES.handwheel_no_wheel);
      else if (s.handwheel === 'no_electric') add(DASH_RULES.handwheel_no_electric);
    } else if (s.machineRoom === 'mrl') {
      add(DASH_RULES.machineRoom_mrl);
    }

    // 紧急电动运行独立于有机房/无机房，均可能配备或未配备
    if (s.emergencyOps === 'no') add(DASH_RULES.noEmergencyOps);

    if (s.bufferType === 'polyurethane' || s.bufferType === 'spring') {
      add(DASH_RULES.buffer_non_hydraulic);
    }

    if (s.suspensionType === 'wire_rope') {
      add(DASH_RULES.suspension_wire_rope);
      if (s.sheaveType !== 'non_metal') {
        add(DASH_RULES.noNonMetalPulley);
      } else if (s.node3_before2024) {
        // 未经 2023 新规监检的非金属反绳轮，仅 (3)(4) 打 √，(1)(2) 置 -
        add(DASH_RULES.nonMetalPulley_before2024);
      }
    } else if (s.suspensionType === 'belt') {
      add(DASH_RULES.suspension_belt);
    }

    if (!s.twoRopes) add(DASH_RULES.notTwoRopes);
    if (!s.safetyWindow) add(DASH_RULES.noSafetyWindow);
    if (!s.safetyDoor) add(DASH_RULES.noSafetyDoor);
    if (!s.pitAccessible) add(DASH_RULES.noPitAccessible);
    if (!s.drumBrake) add(DASH_RULES.notDrumBrake);
    if (!s.nonMetalCounterweight) add(DASH_RULES.notNonMetalCounterweight);

    return Array.from(result);
  }

  // ---------------- 真实楼层站与抽样 ----------------
  function parseMissingFloors(input) {
    const set = new Set();
    if (!input) return set;
    const rawList = Array.isArray(input)
      ? input
      : String(input).split(/[\s,，、;/]+/);
    for (const token of rawList) {
      const cleaned = String(token || '').trim().replace(/^无|层$/g, '');
      if (!cleaned) continue;
      const num = parseInt(cleaned, 10);
      if (Number.isFinite(num) && num !== 0) {
        set.add(num);
      }
    }
    return set;
  }

  function formatMissingFloors(input) {
    const set = parseMissingFloors(input);
    return Array.from(set).sort((a, b) => a - b).join(',');
  }

  function parseThroughDoors(input) {
    const out = [];
    const seen = new Set();
    if (!input) return out;
    const rawList = Array.isArray(input)
      ? input
      : String(input).split(/[\s,，、;/]+/);
    for (const token of rawList) {
      let t = String(token || '').trim().replace(/层|门$/g, '');
      if (!t) continue;
      if (/^\d+$/.test(t)) {
        t = `+${t}`;
      }
      if (!/^\+\d+$/.test(t) && !/^[A-Za-z0-9+\-]+$/.test(t)) continue;
      if (!seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    }
    return out;
  }

  function formatThroughDoors(input) {
    return parseThroughDoors(input).join(',');
  }

  function buildRealFloorList({ floorStart, floorEnd, missingFloors, throughDoors, totalFloors } = {}) {
    const startRaw = floorStart !== undefined && floorStart !== null && String(floorStart).trim() !== ''
      ? parseInt(String(floorStart).trim(), 10)
      : NaN;
    const endRaw = floorEnd !== undefined && floorEnd !== null && String(floorEnd).trim() !== ''
      ? parseInt(String(floorEnd).trim(), 10)
      : NaN;

    let base = [];
    if (Number.isFinite(startRaw) && Number.isFinite(endRaw) && startRaw !== 0 && endRaw !== 0 && startRaw <= endRaw) {
      const missing = parseMissingFloors(missingFloors);
      for (let f = startRaw; f <= endRaw; f++) {
        if (f === 0) continue; // 自动跳过不存在的 0 层
        if (missing.has(f)) continue;
        base.push(f);
        if (base.length >= 200) break;
      }
    }

    if (base.length === 0) {
      const n = Math.max(1, parseInt(totalFloors, 10) || 1);
      const missing = parseMissingFloors(missingFloors);
      for (let f = 1; f <= n; f++) {
        if (missing.has(f)) continue;
        base.push(f);
      }
    }

    const extras = parseThroughDoors(throughDoors);
    if (extras.length > 0) {
      return base.concat(extras);
    }
    return base;
  }

  function isThroughDoorToken(val) {
    return typeof val === 'string' && val.startsWith('+');
  }

  function sampleRealFloors(floorList, options = {}) {
    const full = Array.isArray(floorList) && floorList.length > 0 ? floorList : [1];
    const regular = full.filter((f) => !isThroughDoorToken(f));
    const extras = full.filter((f) => isThroughDoorToken(f));
    const baseFloor = options && options.baseFloor !== undefined ? options.baseFloor : 1;

    if (regular.length === 0) return extras.slice();
    const len = regular.length;
    let pickedRegular;
    if (len === 1) {
      pickedRegular = [regular[0]];
    } else if (len === 2) {
      pickedRegular = [regular[0], regular[1]];
    } else {
      const chosenIdx = new Set([0, len - 1]);
      if (baseFloor !== null && baseFloor !== '') {
        const bIdx = regular.indexOf(Number(baseFloor));
        if (bIdx > 0 && bIdx < len - 1) {
          chosenIdx.add(bIdx);
        }
      }

      const remaining = [];
      for (let i = 0; i < len; i++) {
        if (!chosenIdx.has(i)) remaining.push(i);
      }

      const k = Math.ceil(remaining.length * 0.2);
      for (let i = 1; i <= k; i++) {
        let pos = Math.round(((i - 0.5) * remaining.length) / k);
        pos = Math.max(0, Math.min(remaining.length - 1, pos));
        const idx = remaining[pos];
        if (!chosenIdx.has(idx)) {
          chosenIdx.add(idx);
        } else {
          for (let offset = 1; offset < remaining.length; offset++) {
            const up = pos + offset;
            const down = pos - offset;
            if (up < remaining.length && !chosenIdx.has(remaining[up])) {
              chosenIdx.add(remaining[up]);
              break;
            }
            if (down >= 0 && !chosenIdx.has(remaining[down])) {
              chosenIdx.add(remaining[down]);
              break;
            }
          }
        }
      }

      pickedRegular = Array.from(chosenIdx)
        .sort((a, b) => a - b)
        .map((idx) => regular[idx]);
    }

    return pickedRegular.concat(extras);
  }

  function sampleFloors(totalFloors) {
    const list = buildRealFloorList({ totalFloors });
    return sampleRealFloors(list);
  }

  function randomFixed1(min, max, rng) {
    const rand = typeof rng === 'function' ? rng : Math.random;
    let lo = Number(min);
    let hi = Number(max);
    if (!Number.isFinite(lo)) lo = 0;
    if (!Number.isFinite(hi)) hi = lo;
    if (lo > hi) {
      const tmp = lo;
      lo = hi;
      hi = tmp;
    }
    if (lo === hi) return lo.toFixed(1);
    const loTenths = Math.round(lo * 10);
    const hiTenths = Math.round(hi * 10);
    const pickedTenths = loTenths + Math.floor(rand() * (hiTenths - loTenths + 1));
    return (pickedTenths / 10).toFixed(1);
  }

  function formatFloorLabel(floorNum, floorLabelFormat) {
    if (isThroughDoorToken(floorNum)) return String(floorNum);
    return floorLabelFormat === 'with_unit' ? `${floorNum}层` : String(floorNum);
  }

  function formatFloorRangeText({ floorStart, floorEnd, missingFloors, throughDoors, totalFloors }) {
    const list = buildRealFloorList({ floorStart, floorEnd, missingFloors, throughDoors, totalFloors });
    const hasCustom = String(floorStart ?? '').trim() !== '' && String(floorEnd ?? '').trim() !== '';
    const missStr = formatMissingFloors(missingFloors);
    const extraStr = formatThroughDoors(throughDoors);
    if (!hasCustom) {
      return `1~${list.length}${extraStr ? ` ${extraStr}` : ''}`;
    }
    return `${floorStart}~${floorEnd}${missStr ? ` 无${missStr}` : ''}${extraStr ? ` ${extraStr}` : ''} · ${list.length}${extraStr ? '门' : '层'}`;
  }

  function generateAppendix1Rows(opts = {}) {
    const baseList = Array.isArray(opts.floorList) && opts.floorList.length
      ? opts.floorList
      : buildRealFloorList({ totalFloors: opts.totalFloors, throughDoors: opts.throughDoors });
    const floors = Array.isArray(opts.floors) && opts.floors.length
      ? opts.floors
      : sampleRealFloors(baseList, { baseFloor: opts.baseFloor });
    const over15Years = Boolean(opts.over15Years);
    const over15GapMode = opts.over15GapMode === 'check' ? 'check' : 'number';
    const isFreight = Boolean(opts.isFreight);
    const doorType = opts.doorType === 'side' ? 'side' : 'center';
    const floorLabelFormat = opts.floorLabelFormat || 'plain';
    const rng = opts.rng;

    const gapMin = opts.gapMin !== undefined
      ? Number(opts.gapMin)
      : (isFreight ? DEFAULT_APPENDIX_SETTINGS.freightGapMin : DEFAULT_APPENDIX_SETTINGS.passengerGapMin);
    const gapMax = opts.gapMax !== undefined
      ? Number(opts.gapMax)
      : (isFreight ? DEFAULT_APPENDIX_SETTINGS.freightGapMax : DEFAULT_APPENDIX_SETTINGS.passengerGapMax);

    const unfavorableMin = opts.unfavorableMin !== undefined
      ? Number(opts.unfavorableMin)
      : (doorType === 'side' ? DEFAULT_APPENDIX_SETTINGS.sideGapMin : DEFAULT_APPENDIX_SETTINGS.centerGapMin);
    const unfavorableMax = opts.unfavorableMax !== undefined
      ? Number(opts.unfavorableMax)
      : (doorType === 'side' ? DEFAULT_APPENDIX_SETTINGS.sideGapMax : DEFAULT_APPENDIX_SETTINGS.centerGapMax);

    return floors.map((f) => {
      const label = formatFloorLabel(f, floorLabelFormat);
      if (!over15Years) {
        return [label, '-', '-', '-', '-', '-', '√', '√', '√', '√', '√'];
      }
      if (over15GapMode === 'check') {
        return [label, '√', '√', '√', '√', '√', '√', '√', '√', '√', '√'];
      }
      return [
        label,
        randomFixed1(gapMin, gapMax, rng),
        randomFixed1(gapMin, gapMax, rng),
        randomFixed1(gapMin, gapMax, rng),
        randomFixed1(gapMin, gapMax, rng),
        randomFixed1(unfavorableMin, unfavorableMax, rng),
        '√',
        '√',
        '√',
        '√',
        '√'
      ];
    });
  }

  function generateAppendix2Rows(opts = {}) {
    const baseList = Array.isArray(opts.floorList) && opts.floorList.length
      ? opts.floorList
      : buildRealFloorList({ totalFloors: opts.totalFloors, throughDoors: opts.throughDoors });
    const lockMin = opts.lockMin !== undefined ? Number(opts.lockMin) : DEFAULT_APPENDIX_SETTINGS.lockDepthMin;
    const lockMax = opts.lockMax !== undefined ? Number(opts.lockMax) : DEFAULT_APPENDIX_SETTINGS.lockDepthMax;
    const floorLabelFormat = opts.floorLabelFormat || 'plain';
    const rng = opts.rng;

    return baseList.map((f) => [
      formatFloorLabel(f, floorLabelFormat),
      randomFixed1(lockMin, lockMax, rng)
    ]);
  }

  function buildFrameJsonPayload(rows, colIds) {
    return {
      data: rows.map((row) =>
        row.map((val, idx) => ({
          attribute: {},
          id: (colIds && colIds[idx]) ? colIds[idx] : `col_${idx}`,
          value: String(val),
          versionList: { versions: [] }
        }))
      ),
      header: {}
    };
  }

  // ---------------- JSON 导入与智能匹配 ----------------
  function normalizeId(val) {
    return String(val || '').replace(/[\s\-_#号梯单元楼栋层]/g, '').toUpperCase();
  }

  function normalizeStrict(val) {
    return String(val || '').replace(/\s+/g, '').toUpperCase();
  }

  function normalizeCompany(val) {
    return String(val || '')
      .replace(/\s+/g, '')
      .replace(/(有限公司|有限责任公司|股份有限公司|泰安分公司|分公司|物业管理|物业|小区)$/g, '')
      .toUpperCase();
  }

  function companiesMatch(a, b) {
    const na = normalizeStrict(a);
    const nb = normalizeStrict(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    const ca = normalizeCompany(a);
    const cb = normalizeCompany(b);
    if (ca.length >= 2 && cb.length >= 2 && (ca.includes(cb) || cb.includes(ca))) {
      return true;
    }
    return na.length >= 3 && nb.length >= 3 && (na.includes(nb) || nb.includes(na));
  }

  function parseAcceptanceCode(raw) {
    const text = String(raw || '').trim();
    if (!text) return { declareSeCode: '', flowNo: '', taskSeq: '' };
    const m = text.match(/(\d{12,18})/);
    const code = m ? m[1] : text.replace(/\s+/g, '');
    const flowNo = code.length >= 12 ? code.slice(0, -3) : '';
    const taskSeq = code.length >= 12 ? code.slice(-3) : '';
    return { declareSeCode: code, flowNo, taskSeq };
  }

  function parseImportedPayload(raw) {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    let list = [];
    let unitMeta = {};
    let flowMeta = {};

    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object' && parsed.type === 'presync_tasks') {
      throw new Error('这是电脑端导出的「待检任务包」，请先导入手机端现场核对后再导出回传包');
    } else if (parsed && Array.isArray(parsed.records)) {
      list = parsed.records;
      if (parsed.unitMeta && typeof parsed.unitMeta === 'object') {
        unitMeta = Object.assign({}, parsed.unitMeta);
      }
      if (parsed.flowMeta && typeof parsed.flowMeta === 'object') {
        flowMeta = Object.assign({}, parsed.flowMeta);
      }
    } else {
      throw new Error('JSON 格式不正确：需要包含 records 数组或直接为记录数组');
    }

    const records = list.map((item, idx) => {
      const codeParsed = parseAcceptanceCode(item.declareSeCode || item.acceptanceNo || '');
      const declareSeListId = String(item.declareSeListId || item.taskId || '').trim();
      const declareSeCode = codeParsed.declareSeCode;
      const flowNo = String(item.flowNo || codeParsed.flowNo || '').trim();
      const taskSeq = String(item.taskSeq || codeParsed.taskSeq || '').trim();

      const projectName = String(item.projectName || item.companyName || '').trim();
      const unitLabel = String(item.unitLabel || '').trim();
      const deviceId = String(item.deviceId || declareSeCode || item.id || item.certNo || item.productNo || unitLabel || '').trim();
      const regCode = String(item.regCode || '').trim();
      const certNo = String(item.certNo || '').trim();
      const productNo = String(item.productNo || '').trim();
      const note = String(item.note || item.remark || '').trim();
      const mfgYear = item.mfgYear !== undefined && item.mfgYear !== '' ? String(item.mfgYear).trim() : '';
      const elevatorAgeYears = item.elevatorAgeYears !== undefined && item.elevatorAgeYears !== null && String(item.elevatorAgeYears).trim() !== ''
        ? String(item.elevatorAgeYears).trim()
        : '';

      const rawSwitches = item.switches && typeof item.switches === 'object' ? item.switches : item;
      const switches = normalizeSwitches(rawSwitches);

      const rawOverrides = item.overrides && typeof item.overrides === 'object' ? item.overrides : {};
      const overrides = {};
      ['forceOver15', 'forceBrake125', 'forceNode1', 'isNew2023'].forEach((k) => {
        if (rawOverrides[k] !== undefined) overrides[k] = Boolean(rawOverrides[k]);
      });

      const rawNodeOverrides = item.nodeOverrides && typeof item.nodeOverrides === 'object' ? item.nodeOverrides : {};
      const nodeOverrides = {};
      ['over15Years', 'needBrake125', 'node1_old95', 'node2_before2017', 'node3_before2024'].forEach((k) => {
        const val = rawNodeOverrides[k];
        if (val === true || val === false || val === 'auto') {
          nodeOverrides[k] = val;
        }
      });

      const floorStart = item.floorStart !== undefined && item.floorStart !== null ? String(item.floorStart).trim() : '';
      const floorEnd = item.floorEnd !== undefined && item.floorEnd !== null ? String(item.floorEnd).trim() : '';
      const missingFloors = Array.isArray(item.missingFloors)
        ? formatMissingFloors(item.missingFloors)
        : formatMissingFloors(item.missingFloors || '');
      const throughDoors = formatThroughDoors(item.throughDoors || '');

      const devicePhoto = typeof item.devicePhoto === 'string' && item.devicePhoto.startsWith('data:image/')
        ? item.devicePhoto
        : '';
      const inlineInspectorPhoto = typeof item.inspectorPhoto === 'string' && item.inspectorPhoto.startsWith('data:image/')
        ? item.inspectorPhoto
        : '';

      const itemCredit = String(item.creditCode || '').trim();
      const itemMaintUnit = String(item.maintUnit || '').trim();
      const itemMaintPhone = String(item.maintPhone || '').trim();
      const itemContactName = String(item.contactName || '').trim();
      const itemContactPhone = String(item.contactPhone || '').trim();

      if (flowNo && (item.safetyManager || inlineInspectorPhoto || projectName || itemCredit || itemMaintUnit || itemMaintPhone)) {
        if (!flowMeta[flowNo]) flowMeta[flowNo] = { flowNo, companyName: projectName };
        if (projectName && !flowMeta[flowNo].companyName) flowMeta[flowNo].companyName = projectName;
        if (item.safetyManager && !flowMeta[flowNo].safetyManager) {
          flowMeta[flowNo].safetyManager = String(item.safetyManager).trim();
        }
        if (itemCredit && !flowMeta[flowNo].creditCode) flowMeta[flowNo].creditCode = itemCredit;
        if (itemMaintUnit && !flowMeta[flowNo].maintUnit) flowMeta[flowNo].maintUnit = itemMaintUnit;
        if (itemMaintPhone && !flowMeta[flowNo].maintPhone) flowMeta[flowNo].maintPhone = itemMaintPhone;
        if (itemContactName && !flowMeta[flowNo].contactName) flowMeta[flowNo].contactName = itemContactName;
        if (itemContactPhone && !flowMeta[flowNo].contactPhone) flowMeta[flowNo].contactPhone = itemContactPhone;
        if (inlineInspectorPhoto && !flowMeta[flowNo].inspectorPhoto) {
          flowMeta[flowNo].inspectorPhoto = inlineInspectorPhoto;
        }
      }

      if (projectName && (item.safetyManager || inlineInspectorPhoto || itemCredit || itemMaintUnit || itemMaintPhone)) {
        if (!unitMeta[projectName]) unitMeta[projectName] = {};
        if (item.safetyManager && !unitMeta[projectName].safetyManager) {
          unitMeta[projectName].safetyManager = String(item.safetyManager).trim();
        }
        if (itemCredit && !unitMeta[projectName].creditCode) unitMeta[projectName].creditCode = itemCredit;
        if (itemMaintUnit && !unitMeta[projectName].maintUnit) unitMeta[projectName].maintUnit = itemMaintUnit;
        if (itemMaintPhone && !unitMeta[projectName].maintPhone) unitMeta[projectName].maintPhone = itemMaintPhone;
        if (itemContactName && !unitMeta[projectName].contactName) unitMeta[projectName].contactName = itemContactName;
        if (itemContactPhone && !unitMeta[projectName].contactPhone) unitMeta[projectName].contactPhone = itemContactPhone;
        if (inlineInspectorPhoto && !unitMeta[projectName].inspectorPhoto) {
          unitMeta[projectName].inspectorPhoto = inlineInspectorPhoto;
        }
      }

      return {
        _idx: idx,
        declareSeListId,
        declareSeCode,
        flowNo,
        taskSeq,
        projectName,
        unitLabel,
        deviceId,
        regCode,
        certNo,
        productNo,
        deviceType: String(item.deviceType || '').trim(),
        model: String(item.model || '').trim(),
        paramView: String(item.paramView || '').trim(),
        testBookNum: String(item.testBookNum || '').trim(),
        note,
        mfgYear,
        elevatorAgeYears,
        floorStart,
        floorEnd,
        missingFloors,
        throughDoors,
        devicePhoto,
        checked: item.checked !== undefined ? Boolean(item.checked) : true,
        switches,
        overrides,
        nodeOverrides,
        savedAt: item.savedAt || ''
      };
    });

    return { records, unitMeta, flowMeta };
  }

  function parseImportedJson(raw) {
    return parseImportedPayload(raw).records;
  }

  function findAllMatchesInPool(pool, pageIds, isSameCompany, opts = {}) {
    const strongOnly = Boolean(opts.strongOnly);
    const candidatesRaw = [
      { field: '使用登记证编号', raw: pageIds && pageIds.certNo },
      { field: '注册代码', raw: pageIds && pageIds.regCode },
      { field: '产品编号', raw: pageIds && pageIds.productNo }
    ];
    if (isSameCompany && !strongOnly) {
      candidatesRaw.push({ field: '单位内编号', raw: pageIds && pageIds.unitNo });
    }

    const candidates = candidatesRaw
      .map((c) => ({
        field: c.field,
        raw: String(c.raw || '').trim(),
        strict: normalizeStrict(c.raw),
        loose: normalizeId(c.raw)
      }))
      .filter((c) => c.strict.length > 0);

    if (!candidates.length || !pool.length) return [];

    // 1. 严格精确匹配（跨单位不允许短梯号/unitLabel，且长度至少 6）
    const exactHits = [];
    const exactSeen = new Set();
    for (const cand of candidates) {
      if (!isSameCompany && cand.strict.length < 6) continue;
      for (const rec of pool) {
        const recKeyFields = [rec.certNo, rec.regCode, rec.productNo, rec.deviceId];
        if (isSameCompany && !strongOnly) recKeyFields.push(rec.unitLabel);
        const keys = recKeyFields.map(normalizeStrict).filter(Boolean);
        if (keys.includes(cand.strict) && !exactSeen.has(rec._idx)) {
          exactSeen.add(rec._idx);
          exactHits.push({
            record: rec,
            index: rec._idx !== undefined ? rec._idx : -1,
            matchType: 'exact',
            sameCompany: isSameCompany,
            matchedField: cand.field,
            matchedValue: cand.raw
          });
        }
      }
    }
    if (exactHits.length > 0) return exactHits;
    if (strongOnly) return [];

    // 2. 同单位下支持短梯号/后缀宽松匹配；跨单位至少 6 位
    const minLen = isSameCompany ? 2 : 6;
    const fuzzyHits = [];
    const fuzzySeen = new Set();
    for (const cand of candidates) {
      for (const rec of pool) {
        const recKeyObjs = [
          { src: rec.deviceId, strict: normalizeStrict(rec.deviceId), loose: normalizeId(rec.deviceId) }
        ];
        if (isSameCompany) {
          recKeyObjs.push({ src: rec.unitLabel, strict: normalizeStrict(rec.unitLabel), loose: normalizeId(rec.unitLabel) });
        }
        const recKeys = recKeyObjs.filter((k) => k.strict.length > 0);

        let matched = false;
        for (const k of recKeys) {
          if (k.strict.length >= minLen && cand.strict.length >= minLen && (cand.strict.includes(k.strict) || k.strict.includes(cand.strict))) {
            matched = true;
            break;
          }
          if (
            isSameCompany &&
            k.loose.length >= 1 &&
            cand.loose.length >= 1 &&
            k.loose === cand.loose
          ) {
            matched = true;
            break;
          }
          if (
            isSameCompany &&
            k.loose.length >= 2 &&
            cand.loose.length >= 2 &&
            (cand.loose.includes(k.loose) || k.loose.includes(cand.loose))
          ) {
            matched = true;
            break;
          }
        }
        if (matched && !fuzzySeen.has(rec._idx)) {
          fuzzySeen.add(rec._idx);
          fuzzyHits.push({
            record: rec,
            index: rec._idx !== undefined ? rec._idx : -1,
            matchType: isSameCompany ? 'company_fuzzy' : 'partial',
            sameCompany: isSameCompany,
            matchedField: cand.field,
            matchedValue: cand.raw
          });
        }
      }
    }
    if (fuzzyHits.length > 0) return fuzzyHits;

    // 3. 备注包含匹配（仅同单位或长度 >= 6）
    const noteMinLen = isSameCompany ? 4 : 6;
    const noteHits = [];
    const noteSeen = new Set();
    for (const cand of candidates) {
      for (const rec of pool) {
        const noteNorm = normalizeStrict(rec.note);
        if (noteNorm.length >= noteMinLen && cand.strict.length >= noteMinLen && (cand.strict.includes(noteNorm) || noteNorm.includes(cand.strict))) {
          if (!noteSeen.has(rec._idx)) {
            noteSeen.add(rec._idx);
            noteHits.push({
              record: rec,
              index: rec._idx !== undefined ? rec._idx : -1,
              matchType: 'partial_note',
              sameCompany: isSameCompany,
              matchedField: cand.field,
              matchedValue: cand.raw
            });
          }
        }
      }
    }
    return noteHits;
  }

  function matchFromPool(pool, pageIds, isSameCompany) {
    const hits = findAllMatchesInPool(pool, pageIds, isSameCompany);
    return hits.length === 1 ? hits[0] : null;
  }

  function matchRecordDetailed(records, pageIds) {
    if (!Array.isArray(records) || records.length === 0) {
      return { status: 'none', message: '暂无可匹配记录', candidates: [] };
    }
    const indexed = records.map((r, i) => (r._idx !== undefined ? r : Object.assign({ _idx: i }, r)));
    const pageTaskId = pageIds && pageIds.declareSeListId ? String(pageIds.declareSeListId).trim() : '';
    const pageCodeParsed = parseAcceptanceCode(pageIds && pageIds.declareSeCode);
    const pageCode = pageCodeParsed.declareSeCode;
    const pageFlow = (pageIds && pageIds.flowNo) ? String(pageIds.flowNo).trim() : pageCodeParsed.flowNo;
    const pageCompany = pageIds && pageIds.companyName ? String(pageIds.companyName).trim() : '';

    // 第 1 级：declareSeListId 任务主键精确匹配（查重 + 核验身份一致性）
    const hasIdentityConflict = (hit) => {
      const pageCert = normalizeStrict(pageIds && pageIds.certNo);
      const recCert = normalizeStrict(hit.certNo);
      if (pageCert && recCert && pageCert !== recCert) {
        return `任务标识一致但登记证号冲突（页面 ${pageCert} vs 包内 ${recCert}）`;
      }
      if (pageCompany && hit.projectName && !companiesMatch(hit.projectName, pageCompany) && !(pageCert && recCert && pageCert === recCert)) {
        return `任务标识一致但使用单位冲突（页面 ${pageCompany} vs 包内 ${hit.projectName}）`;
      }
      return '';
    };

    if (pageTaskId) {
      const hits = indexed.filter((r) => r.declareSeListId && String(r.declareSeListId).trim() === pageTaskId);
      if (hits.length > 1) {
        return {
          status: 'conflict',
          message: `回传包内存在 ${hits.length} 条重复任务ID（${pageTaskId}），已禁止自动套用`,
          candidates: hits
        };
      }
      if (hits.length === 1) {
        const hit = hits[0];
        const recCode = parseAcceptanceCode(hit.declareSeCode).declareSeCode;
        if (pageCode && recCode && recCode !== pageCode) {
          return {
            status: 'conflict',
            message: `任务ID一致但受理编号冲突（页面 ${pageCode} vs 包内 ${recCode}），已禁止自动套用`,
            record: hit,
            index: hit._idx,
            candidates: [hit]
          };
        }
        const idErr = hasIdentityConflict(hit);
        if (idErr) {
          return {
            status: 'conflict',
            message: `${idErr}，已禁止自动套用`,
            record: hit,
            index: hit._idx,
            candidates: [hit]
          };
        }
        if (hit.checked === false) {
          return {
            status: 'unchecked',
            message: '命中当前任务，但手机端尚未保存核对，未自动套用',
            record: hit,
            index: hit._idx,
            candidates: [hit]
          };
        }
        return {
          status: 'matched',
          record: hit,
          index: hit._idx,
          matchType: 'task_id',
          sameCompany: true,
          matchedField: '任务ID',
          matchedValue: pageTaskId
        };
      }
    }

    // 第 2 级：完整 15 位受理编号精确匹配（查重 + 核验身份一致性）
    if (pageCode) {
      const hits = indexed.filter((r) => r.declareSeCode && parseAcceptanceCode(r.declareSeCode).declareSeCode === pageCode);
      if (hits.length > 1) {
        return {
          status: 'conflict',
          message: `回传包内存在 ${hits.length} 条重复受理编号（${pageCode}），已禁止自动套用`,
          candidates: hits
        };
      }
      if (hits.length === 1) {
        const hit = hits[0];
        const recTaskId = hit.declareSeListId ? String(hit.declareSeListId).trim() : '';
        if (pageTaskId && recTaskId && recTaskId !== pageTaskId) {
          return {
            status: 'conflict',
            message: `受理编号一致但任务ID冲突（页面 ${pageTaskId} vs 包内 ${recTaskId}），已禁止自动套用`,
            record: hit,
            index: hit._idx,
            candidates: [hit]
          };
        }
        const idErr = hasIdentityConflict(hit);
        if (idErr) {
          return {
            status: 'conflict',
            message: `${idErr}，已禁止自动套用`,
            record: hit,
            index: hit._idx,
            candidates: [hit]
          };
        }
        if (hit.checked === false) {
          return {
            status: 'unchecked',
            message: '命中当前任务，但手机端尚未保存核对，未自动套用',
            record: hit,
            index: hit._idx,
            candidates: [hit]
          };
        }
        return {
          status: 'matched',
          record: hit,
          index: hit._idx,
          matchType: 'accept_code',
          sameCompany: true,
          matchedField: '受理编号',
          matchedValue: pageCode
        };
      }
    }

    // 区分“无冲突任务标识的手工录入”与“明显属于其他受理任务的记录”
    const hasPageTask = Boolean(pageTaskId || pageCode);
    const checkedPool = indexed.filter((r) => r.checked !== false);
    const conflictingTaskPool = [];
    const eligiblePool = [];
    checkedPool.forEach((r) => {
      const rTaskId = r.declareSeListId ? String(r.declareSeListId).trim() : '';
      const rCode = parseAcceptanceCode(r.declareSeCode).declareSeCode;
      const taskMismatch = hasPageTask && (
        (rTaskId && (!pageTaskId || rTaskId !== pageTaskId)) ||
        (rCode && (!pageCode || rCode !== pageCode))
      );
      if (taskMismatch) conflictingTaskPool.push(r);
      else eligiblePool.push(r);
    });

    const resolveHits = (hits) => {
      if (hits.length === 1) return Object.assign({ status: 'matched' }, hits[0]);
      if (hits.length > 1) {
        return {
          status: 'ambiguous',
          message: `命中 ${hits.length} 条候选记录，请从下拉列表手动核对选择`,
          candidates: hits.map((h) => h.record)
        };
      }
      return null;
    };

    // 第 3 级：同流转单内匹配
    if (pageFlow && eligiblePool.length > 0) {
      const sameFlowPool = eligiblePool.filter((r) => r.flowNo && r.flowNo === pageFlow);
      if (sameFlowPool.length > 0) {
        const res = resolveHits(findAllMatchesInPool(sameFlowPool, pageIds, true));
        if (res) return res;
      }
    }

    // 第 4 级：同单位内匹配
    if (pageCompany && eligiblePool.length > 0) {
      const sameCompanyPool = eligiblePool.filter((r) => r.projectName && companiesMatch(r.projectName, pageCompany));
      if (sameCompanyPool.length > 0) {
        const res = resolveHits(findAllMatchesInPool(sameCompanyPool, pageIds, true));
        if (res) return res;
      }
    }

    // 第 5 级：全局严格兜底（不允许跨单位短梯号/unitLabel）
    if (eligiblePool.length > 0) {
      const res = resolveHits(findAllMatchesInPool(eligiblePool, pageIds, false));
      if (res) return res;
    }

    // 防串旧任务：若页面任务不在包中，但包内有同设备的其他受理任务，明确拦阻提示
    if (conflictingTaskPool.length > 0) {
      const wrongHits = findAllMatchesInPool(conflictingTaskPool, pageIds, false, { strongOnly: true });
      if (wrongHits.length > 0) {
        const other = wrongHits[0].record;
        const otherTag = other.declareSeCode || other.declareSeListId || other.unitLabel;
        return {
          status: 'wrong_task',
          message: `回传包缺少当前受理任务（仅存在同设备的另一条任务 ${otherTag}），已禁止自动套用`,
          record: other,
          index: other._idx,
          candidates: wrongHits.map((h) => h.record)
        };
      }
    }

    return { status: 'none', message: '未匹配到当前任务', candidates: [] };
  }

  function matchRecord(records, pageIds) {
    const res = matchRecordDetailed(records, pageIds);
    return res && res.status === 'matched' ? res : null;
  }

  function formatDateCn(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}年${m}月${day}日`;
  }

  function formatDateIso(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function isoToCnDate(isoStr) {
    const m = String(isoStr || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) return '';
    return `${m[1]}年${String(m[2]).padStart(2, '0')}月${String(m[3]).padStart(2, '0')}日`;
  }

  function calcNextInspectionMonth(isoOrDate) {
    if (isoOrDate instanceof Date) {
      return `${isoOrDate.getFullYear() + 1}年${String(isoOrDate.getMonth() + 1).padStart(2, '0')}月`;
    }
    const m = String(isoOrDate || '').match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
    if (m) {
      return `${parseInt(m[1], 10) + 1}年${String(m[2]).padStart(2, '0')}月`;
    }
    const now = new Date();
    return `${now.getFullYear() + 1}年${String(now.getMonth() + 1).padStart(2, '0')}月`;
  }

  function getNextInspectionLabel(over15Years) {
    return over15Years ? '下次检验日期' : '下次检测日期';
  }

  return {
    OLD_INSTRUMENT_PRESET,
    DEFAULT_INSTRUMENT_PRESET,
    DEFAULT_SWITCHES,
    DEFAULT_APPENDIX_SETTINGS,
    DASH_RULES,
    ALWAYS_OK_DEFAULTS,
    APPENDIX1_COL_IDS,
    APPENDIX2_COL_IDS,
    parseMfgDate,
    isFreightDevice,
    predictAgeSwitches,
    normalizeRatedLoad,
    predictFromPageInfo,
    normalizeSwitches,
    computeDashMetaList,
    parseMissingFloors,
    formatMissingFloors,
    parseThroughDoors,
    formatThroughDoors,
    buildRealFloorList,
    sampleRealFloors,
    sampleFloors,
    randomFixed1,
    formatFloorLabel,
    formatFloorRangeText,
    generateAppendix1Rows,
    generateAppendix2Rows,
    buildFrameJsonPayload,
    normalizeId,
    normalizeStrict,
    companiesMatch,
    parseAcceptanceCode,
    parseImportedPayload,
    parseImportedJson,
    matchRecordDetailed,
    matchRecord,
    formatDateCn,
    formatDateIso,
    isoToCnDate,
    calcNextInspectionMonth,
    getNextInspectionLabel
  };
});
