/* ============================================================
   硬件规格数据库 — 前端逻辑（无依赖，静态站点直接运行）
   数据：cpus_db.json / gpus_db.json / socs_db.json
   版本：db_meta.json（scripts/check_update.py 维护）
   功能：厂家→系列→代→型号 层级筛选、发布状态筛选、中英双语、
        详情抽屉（多版本切换）、多型号规格对比（2–8 项）
   ============================================================ */
(function () {
  'use strict';

  /* ---------------- 基础常量 ---------------- */
  const TYPES = ['cpu', 'gpu', 'soc'];
  const TYPE_LABEL = { cpu: 'CPU', gpu: 'GPU', soc: 'SoC' };
  const DB_FILES = { cpu: 'data/cpus_db.json', gpu: 'data/gpus_db.json', soc: 'data/socs_db.json' };
  const META_KEYS = { cpu: 'cpus', gpu: 'gpus', soc: 'socs' };
  const DASH = '<span class="muted">—</span>';
  const nf = new Intl.NumberFormat('en-US');
  const MAX_COMPARE = 8;
  const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>';
  const CMP_HEAD_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="7" height="14" rx="1.5"></rect><rect x="14" y="5" width="7" height="14" rx="1.5"></rect><path d="M10 9h4M10 15h4"></path></svg>';
  const CMP_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="7" height="14" rx="1.5"></rect><rect x="14" y="5" width="7" height="14" rx="1.5"></rect><path d="M10 9h4M10 15h4"></path></svg>';
  const CHEV_SVG = '<svg class="browse-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"></path></svg>';
  /* 处理器 / 显卡分类（来自数据库 products.type） */
  const SEG_ORDER = {
    cpu: ['dk', 'mb', 'dw', 'mw', 'sv', 'ed', 'cs'],
    gpu: ['dk', 'mb', 'dw', 'mw', 'sv', 'sc', 'ed', 'cs', 'cm']
  };
  /* 多语言：资源文件 assets/i18n/zh.js、en.js；引擎 assets/i18n/index.js */
  const I18n = window.HWDB_I18N;
  const t = I18n.t;
  const labelFor = I18n.labelFor;
  const familyLabel = I18n.familyLabel;
  const familyBucketLabel = I18n.familyBucketLabel;
  const genBucketLabel = I18n.genBucketLabel;
  const segmentLabel = I18n.segmentLabel;
  const launchText = I18n.launchText;
  const optionText = I18n.optionText;

  /* 层级分桶（与语言无关，仅做字段归一） */
  function segBucket(type, e) {
    if (type !== 'cpu' && type !== 'gpu') return '';
    return e.segment || '__other__';
  }
  function familyBucket(e) { return e.product || '__none__'; }
  function genBucket(e) { return e.series || '__none__'; }

  /* ---------------- 全局状态 ---------------- */
  const state = {
    type: 'cpu',
    raw: {},
    built: {},
    sort: {
      cpu: { key: 'vendor', dir: 'asc' },
      gpu: { key: 'vendor', dir: 'asc' },
      soc: { key: 'vendor', dir: 'asc' }
    },
    view: 'list',
    query: '',
    vendor: '',
    segment: '',
    family: '',
    gen: '',
    status: '',
    page: 1,
    pageSize: 50,
    meta: null,
    currentEntry: null,
    currentVariant: 0,
    drawerOpen: false,
    compare: { cpu: [], gpu: [], soc: [] },
    compareDiffOnly: false,
    compareOpen: false
  };

  /* ---------------- 小工具 ---------------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function isBlank(v) {
    if (v === null || v === undefined) return true;
    const s = String(v).trim();
    return s === '' || s === '-';
  }
  function numOrNull(v) {
    if (isBlank(v)) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function positiveOrNull(v) {
    const n = numOrNull(v);
    return n !== null && n > 0 ? n : null;
  }
  function posVal(v) {
    if (isBlank(v)) return null;
    const n = Number(v);
    return Number.isFinite(n) && n <= 0 ? null : v;
  }
  function trimNum(v) {
    const n = typeof v === 'number' ? v : Number(String(v).trim());
    if (!Number.isFinite(n)) return String(v);
    if (Number.isInteger(n)) return String(n);
    return String(parseFloat(n.toFixed(3)));
  }
  function fmtInt(v) {
    const n = typeof v === 'number' ? v : Number(String(v).trim());
    if (!Number.isFinite(n)) return String(v);
    if (Number.isInteger(n)) return nf.format(n);
    return parseFloat(n.toFixed(2)).toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  function fmtDec(v) {
    const n = Number(String(v).trim());
    if (!Number.isFinite(n)) return String(v);
    if (n >= 1000) return nf.format(parseFloat(n.toFixed(2)));
    return trimNum(parseFloat(n.toFixed(2)));
  }
  function cmpStr(a, b) {
    return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
  }

  function fmtCache(v) {
    const n = Number(String(v).trim());
    if (!Number.isFinite(n)) return String(v);
    if (n >= 1048576) return trimNum(parseFloat((n / 1048576).toFixed(2))) + ' GB';
    if (n >= 1024) return trimNum(parseFloat((n / 1024).toFixed(2))) + ' MB';
    return trimNum(n) + ' KB';
  }
  function fmtStorage(v) {
    const s = String(v).trim();
    if (s.indexOf(';') >= 0) {
      return s.split(';').map(function (x) { return fmtStorage(x); }).join(' / ');
    }
    const n = Number(s);
    if (!Number.isFinite(n)) return s;
    if (n >= 1024) return trimNum(parseFloat((n / 1024).toFixed(2))) + ' GB';
    return trimNum(n) + ' MB';
  }
  function memSizeText(v) {
    if (isBlank(v)) return '';
    const first = Number(String(v).split(';')[0]);
    if (Number.isFinite(first) && first === 0) return '';
    return fmtStorage(String(v));
  }
  function fmtSocBandwidth(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return String(v);
    if (n >= 1000) return trimNum(parseFloat((n / 1000).toFixed(2))) + ' GB/s';
    return trimNum(n) + ' MB/s';
  }
  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /* ---------------- 发布时间解析 / 格式化 ----------------
     支持: 202603 (YYYYMM) / 20072 (YYYYQ) / "Q1 2027" / 2026 / "2027?" */
  function parseLaunch(input) {
    const s = String(input == null ? '' : input).trim();
    if (!s) return { key: 0, kind: '', year: null, uncertain: false, raw: '' };
    const uncertain = /[?？]/.test(s);
    let m;
    if ((m = s.match(/^(\d{4})(\d{2})$/))) {
      const y = +m[1], mo = +m[2];
      if (mo >= 1 && mo <= 12) return { key: y * 100 + mo, kind: 'ym', year: y, month: mo, uncertain: uncertain, raw: s };
    }
    if ((m = s.match(/^(\d{4})([1-4])$/))) {
      const y = +m[1], q = +m[2];
      return { key: y * 100 + (q * 3 - 2), kind: 'yq', year: y, quarter: q, uncertain: uncertain, raw: s };
    }
    if ((m = s.match(/^Q([1-4])\s*[/-]?\s*(\d{4})/i))) {
      const q = +m[1], y = +m[2];
      return { key: y * 100 + (q * 3 - 2), kind: 'yq', year: y, quarter: q, uncertain: uncertain, raw: s };
    }
    if ((m = s.match(/^(\d{4})\s*[-/ ]?\s*Q([1-4])/i))) {
      const y = +m[1], q = +m[2];
      return { key: y * 100 + (q * 3 - 2), kind: 'yq', year: y, quarter: q, uncertain: uncertain, raw: s };
    }
    if ((m = s.match(/^(\d{4})(?:\D|$)/))) {
      const y = +m[1];
      if (y >= 1970 && y <= 2100) {
        return { key: y * 100 + 12, kind: 'y', year: y, uncertain: uncertain, raw: s };
      }
    }
    const ym = s.match(/(\d{4})/);
    return { key: 0, kind: 'raw', year: ym ? +ym[1] : null, uncertain: uncertain, raw: s };
  }
  /* ---------------- 厂商 / 品牌 / 系列 ---------------- */
  const BRANDS = {
    0: 'Apple', 1: 'HiSilicon', 2: 'MediaTek', 3: 'NVIDIA', 4: 'Qualcomm', 5: 'Samsung',
    6: 'Xiaomi', 7: 'Allwinner', 8: 'Broadcom', 9: 'Freescale', 10: 'Rockchip', 11: 'Unisoc/Spreadtrum',
    12: 'ST-Ericsson', 13: 'Texas Instruments', 14: 'Amlogic', 15: 'Leadcore', 16: 'LG',
    17: 'Marvell/Cavium', 18: 'Intel', 19: 'Ampere', 20: 'Google'
  };

  const VENDOR_COLORS = {
    'AMD': '#e5484d', 'Intel': '#3b82f6', 'NVIDIA': '#22c55e', 'Apple': '#8b93a7', 'HiSilicon': '#dc2626',
    'Qualcomm': '#2563eb', 'MediaTek': '#f97316', 'Samsung': '#3b5bdb', 'Xiaomi': '#fb923c', 'Google': '#60a5fa',
    'Broadcom': '#b91c1c', 'Rockchip': '#0d9488', 'Unisoc/Spreadtrum': '#8b5cf6', 'Allwinner': '#d97706',
    'ST-Ericsson': '#0891b2', 'Texas Instruments': '#dc2626', 'Amlogic': '#e11d48', 'Leadcore': '#7c3aed',
    'LG': '#db2777', 'Marvell/Cavium': '#0f766e', 'Ampere': '#059669', 'Freescale': '#0284c7'
  };
  function vendorColor(name) {
    if (VENDOR_COLORS[name]) return VENDOR_COLORS[name];
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
    return 'hsl(' + h + ' 62% 52%)';
  }

  /* ---------------- 详情分组 ---------------- */
  const GROUPS = {
    cpu: [
      { title: 'groupCoresClocks', keys: ['core_arch', 'code_name', 'variant', 'core_config', 'cores', 'threads', 'core_clk', 'core_clk_boost', 'core_clk_boost_detail', 'multiplier', 'multiplier_max', 'multiplier_unlock', 'core_stepping', 'socket', 'pkg_size', 'fab', 'fab_detail', 'foundry', 'die_size', 'transistor_count', 'mcm', 'mcm_config', 'max_temp', 'vcore', 'tdp', 'ctdp_down', 'ctdp_up', 'instruction_set', 'part_number', 'sspec', 'lauch_price', 'features'] },
      { title: 'groupCache', keys: ['cache_l1_data', 'cache_l1_inst', 'cache_l2', 'cache_l3', 'cache_l4', 'cache_slc'] },
      { title: 'groupMemExpand', keys: ['mem_type', 'mem_channels', 'mem_max', 'mem_bandwidth', 'mem_ecc', 'data_width', 'pcie_lanes', 'pcie_revision', 'pcie_config', 'bus', 'bus_clk', 'bus_speed', 'multi_cpus', 'ports', 'networks'] },
      { title: 'groupIgpuNpu', keys: ['graphics_name', 'graphics_core_config', 'graphics_clk', 'graphics_clk_boost', 'graphics_fp32', 'npu_name', 'npu_perf'] },
      { title: 'groupBench', keys: ['bm_cinebenchr15_single', 'bm_cinebenchr15_multi', 'bm_cinebenchr20_single', 'bm_cinebenchr20_multi', 'bm_cinebenchr23_single', 'bm_cinebenchr23_multi', 'bm_geekbench4_single', 'bm_geekbench4_multi', 'bm_geekbench5_single', 'bm_geekbench5_multi'] },
      { title: 'groupOther', keys: ['notes'] }
    ],
    gpu: [
      { title: 'groupGpuCore', keys: ['chip', 'codename', 'arch', 'variant', 'custom_variant', 'core_clk', 'core_clk_boost', 'shader_clk', 'unified_shaders', 'pixel_shaders', 'vertex_shaders', 'rops', 'tmus', 'rt_cores', 'tensor_cores', 'cu', 'cores', 'fab', 'die_size', 'transistor_count', 'tdp', 'bus', 'multi_gpu', 'num_gpu', 'launch_price'] },
      { title: 'groupGpuMem', keys: ['memory_size', 'memory_type', 'memory_bus_width', 'memory_clk', 'memory_clk_effective', 'memory_band_width', 'cache_l1', 'cache_l1_detail', 'cache_l2', 'cache_l3'] },
      { title: 'groupGpuPerf', keys: ['gflops_single', 'gflops_single_boost', 'gflops_double', 'gflops_double_boost', 'gflops_half', 'gflops_half_boost', 'px_fill_rate', 'px_fill_rate_boost', 'tx_fill_rate', 'tx_fill_rate_boost'] },
      { title: 'groupGpuApi', keys: ['directx', 'directx_fl', 'opengl', 'vulkan', 'opencl', 'cuda'] },
      { title: 'groupOther', keys: ['notes', 'part_numbers', 'display_outputs', 'power_connectors', 'foundry'] }
    ],
    soc: [
      { title: 'groupSocCore', keys: ['model', 'instruction_set', 'core_march', 'variant', 'num_cores', 'num_threads', 'cores', 'core_clk', 'core_clk_max', 'fab', 'die_size', 'transistor_count', 'tdp', 'pkg_size', 'socket', 'data_width'] },
      { title: 'groupSocGpuNpu', keys: ['graphics_name', 'graphics_cores', 'graphics_clk', 'graphics_clk_max', 'graphics_gflops_simple', 'graphics_gflops_simple_max', 'npu_name', 'npu_cores', 'npu_perf'] },
      { title: 'groupSocMemCache', keys: ['mem_type', 'mem_channels', 'mem_buswidth', 'mem_max', 'mem_clk', 'mem_clk_effective', 'mem_bandwidth', 'mem_ecc', 'cache_l1_data', 'cache_l1_inst', 'cache_l2', 'cache_l3', 'cache_slc'] },
      { title: 'groupSocWireless', keys: ['wireless_cellular', 'wireless_wlan', 'wireless_bluetooth', 'wireless_others', 'display_resolution', 'camera_support', 'features'] },
      { title: 'groupOther', keys: ['notes'] }
    ]
  };

  /* ---------------- 字段值格式化 ---------------- */
  const CACHE_KEYS = new Set(['cache_l1_data', 'cache_l1_inst', 'cache_l1', 'cache_l2', 'cache_l3', 'cache_l4', 'cache_slc']);
  const LONG_KEYS = new Set(['features', 'notes', 'core_clk_boost_detail', 'core_march', 'pcie_config', 'instruction_set']);
  const MHZ_KEYS = new Set(['core_clk', 'core_clk_boost', 'core_clk_max', 'bus_clk', 'graphics_clk', 'graphics_clk_boost', 'graphics_clk_max', 'shader_clk', 'memory_clk', 'mem_clk']);
  const WATT_KEYS = new Set(['tdp', 'ctdp_down', 'ctdp_up']);
  const GFLOPS_KEYS = new Set(['graphics_fp32', 'graphics_gflops_simple', 'graphics_gflops_simple_max', 'gflops_single', 'gflops_single_boost', 'gflops_double', 'gflops_double_boost', 'gflops_half', 'gflops_half_boost']);
  const BOOL_KEYS = {
    multiplier_unlock: { '1': 'boolYes', '0': 'boolNo' },
    mem_ecc: { '1': 'boolSupported', '0': 'boolUnsupported' },
    mcm: { '1': 'boolYes', '0': 'boolNo' },
    multi_cpus: { '1': 'boolYes', '0': 'boolNo' },
    // GPU 库中 unified_shaders 是 0/1 标记（是否为统一渲染架构），并非核心数量
    unified_shaders: { '1': 'boolUnified', '0': 'boolSeparate' }
  };
  const ZERO_AS_BLANK = new Set([
    'core_clk', 'core_clk_boost', 'core_clk_max', 'shader_clk', 'graphics_clk', 'graphics_clk_boost', 'graphics_clk_max',
    'memory_size', 'memory_band_width', 'memory_bus_width', 'memory_clk', 'memory_clk_effective',
    'mem_max', 'mem_bandwidth', 'mem_buswidth', 'mem_clk', 'mem_clk_effective'
  ]);

  function fieldValue(type, key, d) {
    const raw = d[key];
    if (isBlank(raw)) return null;
    const s = String(raw).trim();
    if (ZERO_AS_BLANK.has(key) && Number(s) === 0) return null;
    if (key === 'memory_size' && memSizeText(s) === '') return null;
    if (LONG_KEYS.has(key)) return { html: esc(s).replace(/\r?\n/g, '<br>'), long: true };
    if (key === 'released') return { html: esc(s === '1' ? t('statusReleased') : t('statusUnreleased')) };
    if (CACHE_KEYS.has(key)) return { html: esc(fmtCache(s)), num: true };
    if (key === 'lauch_price' || key === 'launch_price') {
      return { html: esc('$' + (Number.isFinite(Number(s)) ? trimNum(s) : s)), num: true };
    }
    if (key === 'pkg_size') {
      const tk = s.replace(/\s*[xX×]\s*/, ' × ');
      return { html: esc(/^\d+(\.\d+)?\s*×\s*\d+(\.\d+)?$/.test(tk) ? tk + ' mm' : s) };
    }
    if (key === 'pcie_revision') return { html: esc('PCIe ' + s.replace(/\//g, ' / ')) };
    if (BOOL_KEYS[key]) {
      const bk = BOOL_KEYS[key][s];
      return { html: esc(bk ? t(bk) : s) };
    }
    if (key === 'transistor_count') {
      const n = Number(s);
      return { html: Number.isFinite(n) ? esc(fmtInt(n)) + ' <span class="unit">' + esc(t('unitMillion')) + '</span>' : esc(s), num: true };
    }
    if (key === 'multiplier' || key === 'multiplier_max') return { html: esc(trimNum(s) + '×'), num: true };
    if (key === 'memory_size') return { html: esc(memSizeText(s)), num: true };
    if (key === 'mem_type' || key === 'memory_type') return { html: esc(s.replace(/\s*;\s*/g, ' / ')) };
    if (key === 'memory_clk_effective' || key === 'mem_clk_effective') return { html: esc(trimNum(s)) + ' <span class="unit">MHz</span>', num: true };
    if (MHZ_KEYS.has(key)) return { html: esc(trimNum(s)) + ' <span class="unit">MHz</span>', num: true };
    if (WATT_KEYS.has(key)) return { html: esc(trimNum(s)) + ' <span class="unit">W</span>', num: true };
    if (key === 'fab') return { html: esc(trimNum(s)) + ' <span class="unit">nm</span>', num: true };
    if (key === 'die_size') return { html: esc(trimNum(s)) + ' <span class="unit">mm²</span>', num: true };
    if (key === 'max_temp') return { html: esc(trimNum(s)) + ' <span class="unit">°C</span>', num: true };
    if (key === 'vcore') return { html: esc(trimNum(s)) + ' <span class="unit">V</span>', num: true };
    if (key === 'mem_max') {
      if (type === 'soc') return { html: esc(fmtStorage(s)), num: true };
      return { html: esc(trimNum(s)) + ' <span class="unit">GB</span>', num: true };
    }
    if (key === 'memory_band_width') return { html: esc(trimNum(s)) + ' <span class="unit">GB/s</span>', num: true };
    if (key === 'mem_bandwidth') {
      if (type === 'soc') return { html: esc(fmtSocBandwidth(s)), num: true };
      return { html: esc(trimNum(s)) + ' <span class="unit">GB/s</span>', num: true };
    }
    if (key === 'mem_buswidth' || key === 'memory_bus_width' || key === 'data_width') return { html: esc(trimNum(s)) + ' <span class="unit">bit</span>', num: true };
    if (GFLOPS_KEYS.has(key)) return { html: esc(fmtDec(s)) + ' <span class="unit">GFLOPS</span>', num: true };
    if (key === 'px_fill_rate' || key === 'px_fill_rate_boost') return { html: esc(fmtDec(s)) + ' <span class="unit">GPixel/s</span>', num: true };
    if (key === 'tx_fill_rate' || key === 'tx_fill_rate_boost') return { html: esc(fmtDec(s)) + ' <span class="unit">GTexel/s</span>', num: true };
    const n = Number(s);
    if (Number.isFinite(n)) return { html: esc(fmtInt(n)), num: true };
    return { html: esc(s) };
  }

  /* ---------------- 搜索文本 ---------------- */
  const searchIndexed = {};
  function buildSearchText(e) {
    const parts = [e.name, e.vendorName, e.product, e.series, e.subtitle || ''];
    for (let i = 0; i < e.variants.length; i++) {
      const v = e.variants[i];
      for (const k in v) {
        const val = v[k];
        if (typeof val === 'string' && val) parts.push(val);
      }
    }
    if (e.gflops && e.gflops.name) parts.push(e.gflops.name);
    return parts.join(' ').toLowerCase();
  }
  /* 搜索索引按需构建：只有真正输入关键字时才遍历各版本字段，降低首屏 CPU / 内存开销 */
  function ensureSearchIndex(type) {
    if (searchIndexed[type]) return;
    const list = state.built[type].list;
    for (const e of list) {
      if (!e.search) e.search = buildSearchText(e);
    }
    searchIndexed[type] = true;
  }
  function uniqJoin(arr, sep) {
    const out = [];
    for (const x of arr) {
      if (!isBlank(x) && out.indexOf(String(x)) < 0) out.push(String(x));
    }
    return out.join(sep);
  }

  /* ---------------- 构建 CPU 数据 ---------------- */
  function makeCpuEntry(vid, vname, row, variants, seriesMap) {
    const d = variants[0] || {};
    const serie = seriesMap.get(String(row.id_serie)) || null;
    const name = row._orphan ? (d.name || '未知型号') : (row.name || d.name || '未知型号');
    const product = serie ? serie.family : '';
    const seriesName = serie ? serie.name : '';
    const launch = parseLaunch(row._orphan ? (d.launch || '') : (row.launch || d.launch || ''));
    const released = d.released !== undefined ? d.released : row.released;
    const e = {
      type: 'cpu', id: vid + '-' + row.id + (row._orphan ? 'd' : ''),
      vendorId: vid, vendorName: vname,
      product: product, familyRaw: product, series: seriesName,
      segment: (serie && serie.segment) ? serie.segment : '__other__',
      productOrder: serie ? serie.productOrder : 0, productId: serie ? serie.productId : 0,
      seriesOrder: serie ? serie.order : 0, seriesId: serie ? serie.sid : 0,
      orderNum: row._orphan ? 1e9 : (numOrNull(row.order_number) !== null ? numOrNull(row.order_number) : 1e9),
      orderId: Number(row.id) || 0,
      name: name, list: row, variants: variants, data: d,
      launch: launch, unreleased: released === '0' || released === '-1'
    };
    e.m = {
      cores: numOrNull(d.cores !== undefined && d.cores !== null ? d.cores : row.cores),
      threads: numOrNull(d.threads),
      baseClk: positiveOrNull(d.core_clk !== undefined && !isBlank(d.core_clk) ? d.core_clk : row.core_clk),
      boostClk: positiveOrNull(d.core_clk_boost !== undefined && !isBlank(d.core_clk_boost) ? d.core_clk_boost : row.core_clk_max),
      tdp: numOrNull(d.tdp), fab: numOrNull(d.fab),
      socket: !isBlank(d.socket) ? String(d.socket) : null,
      launchKey: launch.key > 0 ? launch.key : null
    };
    e.subtitle = uniqJoin([d.code_name, d.core_arch], ' · ').replace(/\s*;\s*/g, ' / ') || seriesName || product || '';
    e.nameLower = name.toLowerCase();
    e.search = null;
    return e;
  }
  function buildCpu(raw) {
    const out = [];
    const vendors = [['amd', 'AMD'], ['intel', 'Intel']];
    for (const pair of vendors) {
      const vid = pair[0], vname = pair[1];
      const products = new Map((raw[vid + '_products'] || []).map(function (p) { return [String(p.id), { name: p.product_name, type: p.type || '', order: Number(p.order_product) || 0, pid: Number(p.id) || 0 }]; }));
      const series = new Map((raw[vid + '_series'] || []).map(function (s) {
        const pr = products.get(String(s.id_product_family)) || {};
        return [String(s.id), { name: s.serie_name, family: pr.name || '', segment: pr.type || '', productOrder: pr.order || 0, productId: pr.pid || 0, order: Number(s.order_family) || 0, sid: Number(s.id) || 0 }];
      }));
      const dataByCpu = new Map();
      for (const d of raw[vid + '_cpu_data'] || []) {
        const k = String(d.id_cpu);
        if (!dataByCpu.has(k)) dataByCpu.set(k, []);
        dataByCpu.get(k).push(d);
      }
      const used = new Set();
      for (const row of raw[vid + '_cpu'] || []) {
        const variants = (dataByCpu.get(String(row.id)) || []).slice().sort(function (a, b) { return Number(a.id) - Number(b.id); });
        for (const v of variants) used.add(v);
        out.push(makeCpuEntry(vid, vname, row, variants, series));
      }
      for (const d of raw[vid + '_cpu_data'] || []) {
        if (used.has(d)) continue;
        out.push(makeCpuEntry(vid, vname, { id: d.id, name: d.name, id_serie: '', launch: d.launch, cores: d.cores, core_clk: d.core_clk, _orphan: true }, [d], series));
      }
    }
    return out;
  }

  /* GPU 着色器数量：统一架构取 pixel_shaders（= vertex_shaders）；老卡为像素 / 顶点分离 */
  function gpuShaderInfo(d) {
    const px = numOrNull(d.pixel_shaders);
    const vx = numOrNull(d.vertex_shaders);
    const flag = !isBlank(d.unified_shaders) ? String(d.unified_shaders).trim() : '';
    const unified = flag === '1' || (flag === '' && px != null && px === vx);
    if (unified) {
      const n = px != null ? px : vx;
      return { unified: true, count: n, px: px, vx: vx, sort: n };
    }
    if (px == null && vx == null) return { unified: false, count: null, px: null, vx: null, sort: null };
    return { unified: false, count: null, px: px, vx: vx, sort: (px || 0) + (vx || 0) };
  }

  /* ---------------- 构建 GPU 数据 ---------------- */
  function makeGpuEntry(vid, vname, row, variants, seriesMap, gflopsMap) {
    const d = variants[0] || {};
    const serie = seriesMap.get(String(row.id_serie)) || null;
    const name = row._orphan ? (d.name || '未知型号') : (row.name || d.name || '未知型号');
    const product = serie ? serie.family : '';
    const seriesName = serie ? serie.name : '';
    const launch = parseLaunch(row._orphan ? (d.launch || '') : (row.launch || d.launch || ''));
    const released = d.released !== undefined ? d.released : row.released;
    const e = {
      type: 'gpu', id: vid + '-' + row.id + (row._orphan ? 'd' : ''),
      vendorId: vid, vendorName: vname,
      product: product, familyRaw: product, series: seriesName,
      segment: (serie && serie.segment) ? serie.segment : '__other__',
      productOrder: serie ? serie.productOrder : 0, productId: serie ? serie.productId : 0,
      seriesOrder: serie ? serie.order : 0, seriesId: serie ? serie.sid : 0,
      orderNum: row._orphan ? 1e9 : (numOrNull(row.order_number) !== null ? numOrNull(row.order_number) : 1e9),
      orderId: Number(row.id) || 0,
      name: name, list: row, variants: variants, data: d,
      launch: launch, unreleased: released === '0' || released === '-1',
      gflops: gflopsMap ? (gflopsMap.get(name) || null) : null
    };
    const shaderInfo = gpuShaderInfo(d);
    e.m = {
      shaders: shaderInfo.sort,
      baseClk: positiveOrNull(!isBlank(d.core_clk) ? d.core_clk : row.clock),
      boostClk: positiveOrNull(d.core_clk_boost),
      memSize: positiveOrNull(d.memory_size) || (isBlank(d.memory_size) ? null : parseFloat(String(d.memory_size).split(';')[0])),
      memType: isBlank(d.memory_type) ? null : String(d.memory_type),
      bandwidth: positiveOrNull(d.memory_band_width),
      tdp: numOrNull(d.tdp), fab: numOrNull(d.fab),
      launchKey: launch.key > 0 ? launch.key : null
    };
    e.subtitle = uniqJoin([d.codename || d.chip, d.arch], ' · ').replace(/\s*;\s*/g, ' / ') || seriesName || product || '';
    e.nameLower = name.toLowerCase();
    e.search = null;
    return e;
  }
  function buildGpu(raw) {
    const out = [];
    const vendors = [['amd', 'AMD'], ['intel', 'Intel'], ['nvidia', 'NVIDIA']];
    for (const pair of vendors) {
      const vid = pair[0], vname = pair[1];
      const products = new Map((raw[vid + '_products'] || []).map(function (p) { return [String(p.id), { name: p.product_name, type: p.type || '', order: Number(p.order_product) || 0, pid: Number(p.id) || 0 }]; }));
      const series = new Map((raw[vid + '_series'] || []).map(function (s) {
        const pr = products.get(String(s.id_product_family)) || {};
        return [String(s.id), { name: s.serie_name, family: pr.name || '', segment: pr.type || '', productOrder: pr.order || 0, productId: pr.pid || 0, order: Number(s.order_family) || 0, sid: Number(s.id) || 0 }];
      }));
      const gflopsMap = new Map((raw[vid + '_gflops'] || []).map(function (x) { return [x.name, x]; }));
      const dataByGpu = new Map();
      for (const d of raw[vid + '_gpu_data'] || []) {
        const k = String(d.id_gpu);
        if (!dataByGpu.has(k)) dataByGpu.set(k, []);
        dataByGpu.get(k).push(d);
      }
      const used = new Set();
      for (const row of raw[vid + '_gpu'] || []) {
        const variants = (dataByGpu.get(String(row.id)) || []).slice().sort(function (a, b) { return Number(a.id) - Number(b.id); });
        for (const v of variants) used.add(v);
        out.push(makeGpuEntry(vid, vname, row, variants, series, gflopsMap));
      }
      for (const d of raw[vid + '_gpu_data'] || []) {
        if (used.has(d)) continue;
        out.push(makeGpuEntry(vid, vname, { id: d.id, name: d.name, id_serie: '', launch: d.launch, clock: d.core_clk, _orphan: true }, [d], series, gflopsMap));
      }
    }
    for (const d of raw.custom_gpu_data || []) {
      const name = d.name || '定制型号';
      const vname = /^NVIDIA/i.test(name) ? 'NVIDIA' : (/^(AMD|ATI|Radeon)/i.test(name) ? 'AMD' : '其他');
      const e = makeGpuEntry('custom', vname, { id: d.id, name: name, id_serie: '', launch: d.launch, _orphan: true }, [d], new Map(), null);
      e.id = 'custom-' + d.id;
      e.custom = true;
      e.product = '__custom__';
      e.familyRaw = '__custom__';
      e.segment = '__other__';
      e.series = d.custom_variant || t('customVariantDefault');
      e.subtitle = d.custom_variant || '';
      e.search = null;
      out.push(e);
    }
    return out;
  }

  /* ---------------- 构建 SoC 数据 ---------------- */
  function makeSocEntry(vid, vname, row, variants, seriesMap) {
    const d = variants[0] || {};
    const serie = seriesMap.get(String(row.id_serie)) || null;
    const name = row._orphan ? (d.name || '未知型号') : (row.name || d.name || '未知型号');
    /* SoC-L 层级：品牌 → 系列（soc_series.serie_name，如 Dimensity Series）→ 型号 */
    const seriesName = serie ? serie.name : '';
    const launch = parseLaunch(row._orphan ? (d.launch || '') : (row.launch || d.launch || ''));
    const released = d.released !== undefined ? d.released : row.released;
    const e = {
      type: 'soc', id: 'soc-' + row.id + (row._orphan ? 'd' : ''),
      vendorId: String(vid), vendorName: vname,
      product: seriesName, familyRaw: seriesName, series: '',
      segment: '',
      familyOrder: serie ? serie.order : 0, familyId: serie ? serie.sid : 0,
      orderNum: row._orphan ? 1e9 : (numOrNull(row.order_number) !== null ? numOrNull(row.order_number) : 1e9),
      orderId: Number(row.id) || 0,
      name: name, list: row, variants: variants, data: d,
      launch: launch, unreleased: released === '0' || released === '-1'
    };
    e.m = {
      cores: numOrNull(!isBlank(d.num_cores) ? d.num_cores : row.cores),
      threads: numOrNull(d.num_threads),
      baseClk: positiveOrNull(d.core_clk),
      boostClk: positiveOrNull(d.core_clk_max),
      gpuName: isBlank(d.graphics_name) ? null : String(d.graphics_name),
      memType: isBlank(d.mem_type) ? null : String(d.mem_type),
      fab: numOrNull(d.fab), tdp: numOrNull(d.tdp),
      launchKey: launch.key > 0 ? launch.key : null
    };
    e.subtitle = !isBlank(d.model) ? String(d.model) : (seriesName || '');
    e.nameLower = name.toLowerCase();
    e.search = null;
    return e;
  }
  function buildSoc(raw) {
    const out = [];
    const seriesMap = new Map((raw.soc_series || []).map(function (s) {
      return [String(s.id), { name: s.serie_name, order: Number(s.order_family) || 0, sid: Number(s.id) || 0 }];
    }));
    const dataBySoc = new Map();
    for (const d of raw.soc_data || []) {
      const k = String(d.id_soc);
      if (!dataBySoc.has(k)) dataBySoc.set(k, []);
      dataBySoc.get(k).push(d);
    }
    const used = new Set();
    for (const row of raw.soc_list || []) {
      const brandId = String(row.id_brand);
      const vname = BRANDS[brandId] || ('品牌 ' + brandId);
      const variants = (dataBySoc.get(String(row.id)) || []).slice().sort(function (a, b) { return Number(a.id) - Number(b.id); });
      for (const v of variants) used.add(v);
      out.push(makeSocEntry(brandId, vname, row, variants, seriesMap));
    }
    for (const d of raw.soc_data || []) {
      if (used.has(d)) continue;
      const brandId = String(d.id_brand);
      const vname = BRANDS[brandId] || ('品牌 ' + brandId);
      out.push(makeSocEntry(brandId, vname, { id: d.id, name: d.name, id_serie: '', id_brand: brandId, launch: d.launch, cores: d.num_cores, _orphan: true }, [d], seriesMap));
    }
    return out;
  }

  const BUILDERS = { cpu: buildCpu, gpu: buildGpu, soc: buildSoc };

  /* ============================================================
     表格单元格
     ============================================================ */
  function vendorCell(e) {
    return '<span class="vendor"><i class="vendor-dot" style="background:' + vendorColor(e.vendorName) + '"></i>' + esc(e.vendorName) + '</span>';
  }
  function pairHtml(a, b) {
    const am = isBlank(a), bm = isBlank(b);
    if (am && bm) return DASH;
    if (am) return esc(trimNum(b));
    if (bm) return esc(trimNum(a));
    return esc(trimNum(a)) + '<span class="slash">/</span>' + esc(trimNum(b));
  }
  function unitHtml(val, unit) {
    if (isBlank(val)) return DASH;
    return esc(trimNum(val)) + '<span class="unit">' + unit + '</span>';
  }
  function plainCell(txt) { return isBlank(txt) ? DASH : esc(txt); }
  function genCell(e) {
    if (!e.series) return DASH;
    return '<span class="gen-tag" title="' + esc(e.series) + '">' + esc(e.series) + '</span>';
  }
  function modelCell(e) {
    const badge = e.variants.length > 1
      ? '<span class="vbadge" title="' + esc(t('variantBadgeTitle', { n: e.variants.length })) + '">' + esc(t('variantBadge', { n: e.variants.length })) + '</span>'
      : '';
    const sub = e.subtitle ? '<div class="model-sub">' + esc(e.subtitle) + '</div>' : '';
    return '<div class="model-name"><span>' + esc(e.name) + '</span>' + badge + '</div>' + sub;
  }
  function launchCell(e) {
    const txt = launchText(e.launch);
    if (!txt) return DASH;
    const pill = e.unreleased ? '<span class="status-pill" title="' + esc(t('statusPillTitle')) + '">' + esc(t('statusUnreleased')) + '</span>' : '';
    return '<div class="launch-cell"><span>' + esc(txt) + '</span>' + pill + '</div>';
  }
  function cpuCoresCell(e) {
    const d = e.data || {}, row = e.list || {};
    const c = !isBlank(d.cores) ? d.cores : row.cores;
    return pairHtml(c, d.threads);
  }
  function cpuClkCell(e) {
    const d = e.data || {}, row = e.list || {};
    const base = posVal(!isBlank(d.core_clk) ? d.core_clk : row.core_clk);
    const boost = posVal(!isBlank(d.core_clk_boost) ? d.core_clk_boost : row.core_clk_max);
    return pairHtml(base, boost);
  }
  function gpuShadersCell(e) {
    const info = gpuShaderInfo(e.data || {});
    if (info.unified) {
      if (info.count == null) return DASH;
      return esc(nf.format(info.count));
    }
    if (info.px == null && info.vx == null) return DASH;
    return '<span title="Pixel / Vertex shaders">' + (info.px == null ? '—' : esc(nf.format(info.px))) +
      '<span class="slash">/</span>' + (info.vx == null ? '—' : esc(nf.format(info.vx))) + '</span>';
  }
  function gpuClkCell(e) {
    const d = e.data || {}, row = e.list || {};
    return pairHtml(posVal(!isBlank(d.core_clk) ? d.core_clk : row.clock), posVal(d.core_clk_boost));
  }
  function gpuMemCell(e) {
    const d = e.data || {};
    const size = memSizeText(d.memory_size);
    const type = isBlank(d.memory_type) ? '' : String(d.memory_type).replace(/\s*;\s*/g, ' / ');
    if (!size && !type) return DASH;
    const main = size || '—';
    const sub = type ? '<span class="mem-sub">' + esc(type) + '</span>' : '';
    return '<span class="mem-main">' + esc(main) + '</span>' + sub;
  }
  function gpuBandwidthCell(e) { return unitHtml(e.m.bandwidth, 'GB/s'); }
  function socCoresCell(e) {
    const d = e.data || {}, row = e.list || {};
    const c = !isBlank(d.num_cores) ? d.num_cores : row.cores;
    return pairHtml(c, d.num_threads);
  }
  function socClkCell(e) { const d = e.data || {}; return pairHtml(posVal(d.core_clk), posVal(d.core_clk_max)); }
  function socGpuCell(e) { const d = e.data || {}; return isBlank(d.graphics_name) ? DASH : '<span title="' + esc(d.graphics_name) + '">' + esc(d.graphics_name) + '</span>'; }
  function socMemCell(e) {
    const d = e.data || {};
    if (isBlank(d.mem_type)) return DASH;
    const txt = String(d.mem_type).replace(/\s*;\s*/g, ' / ');
    return '<span class="src-cell" title="' + esc(txt) + '">' + esc(txt) + '</span>';
  }

  /* ---------------- 表格列定义（厂家 → 系列 → 代 → 型号 → 规格） ---------------- */
  const TABLE_COLS = {
    cpu: [
      { key: 'vendor', labelKey: 'colVendor', cls: 'col-vendor', numeric: false, sort: function (e) { return e.vendorName; }, cell: vendorCell },
      { key: 'product', labelKey: 'colSeries', cls: 'col-series', numeric: false, sort: function (e) { return e.product ? familyLabel(e.type, e.product) : null; }, cell: function (e) { return plainCell(familyLabel(e.type, e.product)); } },
      { key: 'gen', labelKey: 'colGen', cls: 'col-gen', numeric: false, sort: function (e) { return e.series || null; }, cell: genCell },
      { key: 'name', labelKey: 'colModel', cls: 'col-model', numeric: false, sort: function (e) { return e.nameLower; }, cell: modelCell },
      { key: 'cores', labelKey: 'colCoresThreads', numeric: true, sort: function (e) { return e.m.cores; }, cell: cpuCoresCell },
      { key: 'clk', labelKey: 'colCpuClk', numeric: true, sort: function (e) { return e.m.baseClk; }, cell: cpuClkCell },
      { key: 'tdp', labelKey: 'colTdp', numeric: true, sort: function (e) { return e.m.tdp; }, cell: function (e) { return unitHtml(e.m.tdp, 'W'); } },
      { key: 'fab', labelKey: 'colFab', numeric: true, sort: function (e) { return e.m.fab; }, cell: function (e) { return unitHtml(e.m.fab, 'nm'); } },
      { key: 'socket', labelKey: 'colSocket', numeric: false, sort: function (e) { return e.m.socket; }, cell: function (e) { return plainCell(e.m.socket); } },
      { key: 'launch', labelKey: 'colLaunch', numeric: true, sort: function (e) { return e.m.launchKey; }, cell: launchCell }
    ],
    gpu: [
      { key: 'vendor', labelKey: 'colVendor', cls: 'col-vendor', numeric: false, sort: function (e) { return e.vendorName; }, cell: vendorCell },
      { key: 'product', labelKey: 'colSeries', cls: 'col-series', numeric: false, sort: function (e) { return e.product ? familyLabel(e.type, e.product) : null; }, cell: function (e) { return plainCell(familyLabel(e.type, e.product)); } },
      { key: 'gen', labelKey: 'colGen', cls: 'col-gen', numeric: false, sort: function (e) { return e.series || null; }, cell: genCell },
      { key: 'name', labelKey: 'colModel', cls: 'col-model', numeric: false, sort: function (e) { return e.nameLower; }, cell: modelCell },
      { key: 'shaders', labelKey: 'colGpuShaders', numeric: true, sort: function (e) { return e.m.shaders; }, cell: gpuShadersCell },
      { key: 'clk', labelKey: 'colGpuClk', numeric: true, sort: function (e) { return e.m.baseClk; }, cell: gpuClkCell },
      { key: 'mem', labelKey: 'colGpuMem', numeric: true, sort: function (e) { return e.m.memSize; }, cell: gpuMemCell },
      { key: 'bandwidth', labelKey: 'colGpuBandwidth', numeric: true, sort: function (e) { return e.m.bandwidth; }, cell: gpuBandwidthCell },
      { key: 'tdp', labelKey: 'colTdp', numeric: true, sort: function (e) { return e.m.tdp; }, cell: function (e) { return unitHtml(e.m.tdp, 'W'); } },
      { key: 'fab', labelKey: 'colFab', numeric: true, sort: function (e) { return e.m.fab; }, cell: function (e) { return unitHtml(e.m.fab, 'nm'); } },
      { key: 'launch', labelKey: 'colLaunch', numeric: true, sort: function (e) { return e.m.launchKey; }, cell: launchCell }
    ],
    soc: [
      { key: 'vendor', labelKey: 'colVendor', cls: 'col-vendor', numeric: false, sort: function (e) { return e.vendorName; }, cell: vendorCell },
      { key: 'product', labelKey: 'colSeries', cls: 'col-series', numeric: false, sort: function (e) { return e.product ? familyLabel('soc', e.product) : null; }, cell: function (e) { return plainCell(familyLabel('soc', e.product)); } },
      { key: 'name', labelKey: 'colModel', cls: 'col-model', numeric: false, sort: function (e) { return e.nameLower; }, cell: modelCell },
      { key: 'cores', labelKey: 'colCoresThreads', numeric: true, sort: function (e) { return e.m.cores; }, cell: socCoresCell },
      { key: 'clk', labelKey: 'colSocClk', numeric: true, sort: function (e) { return e.m.baseClk; }, cell: socClkCell },
      { key: 'gpu', labelKey: 'colGpu', numeric: false, sort: function (e) { return e.m.gpuName; }, cell: socGpuCell },
      { key: 'mem', labelKey: 'colSocMem', numeric: false, sort: function (e) { return e.m.memType; }, cell: socMemCell },
      { key: 'fab', labelKey: 'colFab', numeric: true, sort: function (e) { return e.m.fab; }, cell: function (e) { return unitHtml(e.m.fab, 'nm'); } },
      { key: 'tdp', labelKey: 'colTdp', numeric: true, sort: function (e) { return e.m.tdp; }, cell: function (e) { return unitHtml(e.m.tdp, 'W'); } },
      { key: 'launch', labelKey: 'colLaunch', numeric: true, sort: function (e) { return e.m.launchKey; }, cell: launchCell }
    ]
  };

  /* ============================================================
     数据加载
     ============================================================ */
  const rawPromises = {};
  function fetchRaw(type) {
    if (!rawPromises[type]) {
      rawPromises[type] = fetch(DB_FILES[type]).then(function (r) {
        if (!r.ok) throw new Error(DB_FILES[type] + ': HTTP ' + r.status);
        return r.json();
      }).then(function (raw) {
        state.raw[type] = raw;
        return raw;
      }).catch(function (err) {
        delete rawPromises[type];
        throw err;
      });
    }
    return rawPromises[type];
  }
  function ensureBuilt(type) {
    if (state.built[type]) return Promise.resolve(state.built[type]);
    return fetchRaw(type).then(function (raw) {
      const list = BUILDERS[type](raw);
      const byId = new Map();
      for (const e of list) byId.set(e.id, e);
      state.built[type] = { list: list, byId: byId };
      const countEl = document.getElementById('count-' + type);
      if (countEl) countEl.textContent = nf.format(list.length);
      return state.built[type];
    });
  }

  /* ---------------- 加载层 / Toast ---------------- */
  function showLoader(text) {
    const el = $('#loader');
    $('.loader-card', el).classList.remove('is-error');
    $('#loader-text').textContent = text || t('loadingDefault');
    el.hidden = false;
  }
  function hideLoader() { $('#loader').hidden = true; }
  function showLoadError(err) {
    const el = $('#loader');
    $('.loader-card', el).classList.add('is-error');
    $('#loader-text').textContent = t('loadError', { msg: err && err.message ? err.message : String(err) });
    el.hidden = false;
  }
  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2200);
  }

  /* ============================================================
     静态文案本地化
     ============================================================ */
  /* 按已加载的语言资源填充语言下拉框（选项名为各语言自称，不随界面语言变化） */
  function populateLangSelect() {
    const sel = $('#lang-select');
    if (!sel) return;
    sel.innerHTML = I18n.available().map(function (code) {
      return '<option value="' + esc(code) + '">' + esc(I18n.langName(code)) + '</option>';
    }).join('');
    sel.value = I18n.getLang();
  }
  function applyStaticI18n() {
    document.documentElement.lang = I18n.htmlLang();
    document.title = t('title');
    $$('[data-i18n]').forEach(function (el) { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n-placeholder]').forEach(function (el) { el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder)); });
    $$('[data-i18n-title]').forEach(function (el) { el.setAttribute('title', t(el.dataset.i18nTitle)); });
    $$('[data-i18n-aria]').forEach(function (el) { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
    const ls = $('#lang-select');
    if (ls) {
      ls.value = I18n.getLang();
      ls.title = t('langToggle');
      ls.setAttribute('aria-label', t('langToggle'));
    }
    const tb = $('#theme-toggle');
    tb.title = t('themeToggle');
    tb.setAttribute('aria-label', t('themeToggle'));
    $$('#view-toggle .view-btn').forEach(function (b) {
      b.title = t(b.dataset.view === 'list' ? 'viewList' : 'viewTable');
    });
  }

  /* ---------------- 元数据 / 版本 ---------------- */
  function renderMeta() {
    const type = state.type;
    const key = META_KEYS[type];
    const meta = state.meta;
    const src = meta && meta.sources ? meta.sources[key] : null;
    const upd = (src && src.updated_at) || (meta && meta.updated_at) || null;
    const updEl = $('#updated-at');
    updEl.textContent = upd ? fmtDateTime(upd) : t('unknown');
    const pill = $('#updated-pill');
    if (src) {
      pill.title = t('pillTitle', {
        updated: fmtDateTime(upd),
        utc: upd || '—',
        checked: meta.checked_at ? fmtDateTime(meta.checked_at) : '—',
        release: src.release,
        version: src.version
      });
    } else {
      pill.title = t('updatedPillNoMeta');
    }
    const introMeta = $('#intro-meta');
    const footerMeta = $('#footer-meta');
    if (meta && meta.sources) {
      introMeta.innerHTML = ['cpus', 'gpus', 'socs'].map(function (k) {
        const s = meta.sources[k];
        if (!s) return '';
        return '<span class="meta-chip">' + esc(s.label || k) + ' <b>v' + esc(s.version == null ? '—' : s.version) +
          '</b> · release ' + esc(s.release == null ? '—' : s.release) + '</span>';
      }).join('');
      footerMeta.textContent = t('footerMeta', { updated: fmtDateTime(meta.updated_at), checked: fmtDateTime(meta.checked_at) });
    } else {
      introMeta.innerHTML = '';
      footerMeta.textContent = '';
    }
  }

  /* ---------------- 渲染：统计卡片 ---------------- */
  function renderStats() {
    const type = state.type;
    const list = state.built[type].list;
    const src = state.meta && state.meta.sources ? state.meta.sources[META_KEYS[type]] : null;
    const vendors = new Set();
    let variantCount = 0, latest = null;
    for (const e of list) {
      vendors.add(e.vendorName);
      variantCount += Math.max(1, e.variants.length);
      if (!e.unreleased && e.launch.key > 0) {
        if (!latest || e.launch.key > latest.launch.key) latest = e;
      }
    }
    if (!latest) {
      for (const e of list) {
        if (e.launch.key > 0 && (!latest || e.launch.key > latest.launch.key)) latest = e;
      }
    }
    const vendorNames = Array.from(vendors);
    const version = src && src.version != null ? 'v' + src.version : '—';
    const sub = src
      ? t('statsVersionSub', { release: src.release, date: fmtDate(src.updated_at) })
      : t('statsVersionSubNoMeta');
    const latestText = latest ? launchText(latest.launch) : '';
    $('#stats').innerHTML =
      '<div class="stat-card"><div class="stat-label">' + esc(t('statsModels')) + '</div><div class="stat-value">' + nf.format(list.length) + '</div><div class="stat-sub">' + esc(t('statsModelsSub', { type: TYPE_LABEL[type], n: nf.format(variantCount) })) + '</div></div>' +
      '<div class="stat-card"><div class="stat-label">' + esc(t('statsVendors')) + '</div><div class="stat-value">' + vendors.size + '</div><div class="stat-sub">' + esc(vendorNames.slice(0, 6).join(' · ')) + (vendors.size > 6 ? esc(t('statsVendorsEtc')) : '') + '</div></div>' +
      '<div class="stat-card"><div class="stat-label">' + esc(t('statsLatest')) + '</div><div class="stat-value">' + (latestText ? esc(latestText) : '—') + '</div><div class="stat-sub">' + (latest ? esc(latest.name) : '—') + '</div></div>' +
      '<div class="stat-card"><div class="stat-label">' + esc(t('statsVersion')) + '</div><div class="stat-value">' + esc(version) + '</div><div class="stat-sub">' + esc(sub) + '</div></div>';
  }

  /* ---------------- 渲染：级联筛选器（厂家 → 系列 → 代 + 状态） ---------------- */
  /* 厂家排序（与对应 App 一致）：CPU：AMD → Intel；GPU：AMD → NVIDIA → Intel；SoC：按品牌名 A→Z */
  const VENDOR_ORDER = { cpu: ['AMD', 'Intel'], gpu: ['AMD', 'NVIDIA', 'Intel'] };
  function orderedVendors(type, list) {
    const counts = countBy(list, function (e) { return e.vendorName; });
    const vendors = Array.from(counts.keys());
    if (type === 'soc') {
      vendors.sort(function (a, b) { return cmpStr(a.toUpperCase(), b.toUpperCase()); });
      return vendors;
    }
    const order = VENDOR_ORDER[type] || [];
    vendors.sort(function (a, b) {
      let ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia < 0) ia = 999; if (ib < 0) ib = 999;
      return ia - ib || cmpStr(a, b);
    });
    return vendors;
  }
  /* 系列排序：按数据库 order_product / order_family 降序（新系列在前），同序按产品 id 升序 */
  function orderedFamilies(type, arr, keys) {
    const meta = new Map();
    for (const e of arr) {
      const k = familyBucket(e);
      const ord = type === 'soc' ? (e.familyOrder || 0) : (e.productOrder || 0);
      const pid = type === 'soc' ? (e.familyId || 0) : (e.productId || 0);
      const cur = meta.get(k);
      if (!cur) meta.set(k, { ord: ord, pid: pid });
      else {
        if (ord > cur.ord) cur.ord = ord;
        if (ord >= cur.ord && pid < cur.pid) cur.pid = pid;
      }
    }
    return keys.slice().sort(function (a, b) {
      if (a === '__none__') return 1;
      if (b === '__none__') return -1;
      const ma = meta.get(a) || { ord: 0, pid: 0 }, mb = meta.get(b) || { ord: 0, pid: 0 };
      return (mb.ord - ma.ord) || (ma.pid - mb.pid) || cmpStr(familyBucketLabel(type, a), familyBucketLabel(type, b));
    });
  }
  /* 代排序：按 series.order_family 降序（新代在前），同序按 series id 升序 */
  function orderedGens(arr, keys) {
    const meta = new Map();
    for (const e of arr) {
      if (isBlank(e.series)) continue;
      const cur = meta.get(e.series);
      if (!cur) meta.set(e.series, { ord: e.seriesOrder || 0, sid: e.seriesId || 0 });
      else {
        if ((e.seriesOrder || 0) > cur.ord) cur.ord = e.seriesOrder || 0;
        if ((e.seriesOrder || 0) >= cur.ord && (e.seriesId || 0) < cur.sid) cur.sid = e.seriesId || 0;
      }
    }
    return keys.slice().sort(function (a, b) {
      if (a === '__none__') return 1;
      if (b === '__none__') return -1;
      const ma = meta.get(a) || { ord: 0, sid: 0 }, mb = meta.get(b) || { ord: 0, sid: 0 };
      return (mb.ord - ma.ord) || (ma.sid - mb.sid) || cmpStr(genBucketLabel(a), genBucketLabel(b));
    });
  }
  function defaultVendorFor(type) {
    if (!state.built[type]) return '';
    const arr = orderedVendors(type, state.built[type].list);
    return arr[0] || '';
  }
  function renderFilters() {
    const type = state.type;
    const list = state.built[type].list;

    /* 厂家 */
    const vCount = new Map();
    for (const e of list) vCount.set(e.vendorName, (vCount.get(e.vendorName) || 0) + 1);
    if (state.vendor && !vCount.has(state.vendor)) state.vendor = '';
    const vendors = orderedVendors(type, list);
    const vSel = $('#filter-vendor');
    vSel.innerHTML = '<option value="">' + esc(t('allVendors')) + '</option>' + vendors.map(function (v) {
      return '<option value="' + esc(v) + '">' + esc(optionText(v, vCount.get(v))) + '</option>';
    }).join('');
    vSel.value = state.vendor;

    /* 类型（受厂家约束；仅 CPU / GPU 使用） */
    const byVendor = state.vendor ? list.filter(function (e) { return e.vendorName === state.vendor; }) : list;
    let bySegment = byVendor;
    const segWrap = $('#seg-wrap');
    if (type === 'cpu' || type === 'gpu') {
      if (segWrap) segWrap.hidden = false;
      const sCount = new Map();
      for (const e of byVendor) {
        const code = segBucket(type, e);
        sCount.set(code, (sCount.get(code) || 0) + 1);
      }
      if (state.segment && !sCount.has(state.segment)) state.segment = '';
      const ordered = (SEG_ORDER[type] || []).filter(function (c) { return sCount.has(c); });
      Array.from(sCount.keys()).filter(function (c) { return ordered.indexOf(c) < 0; }).sort(cmpStr).forEach(function (c) { ordered.push(c); });
      const segSel = $('#filter-segment');
      if (segSel) {
        segSel.innerHTML = '<option value="">' + esc(t('allSegments')) + '</option>' + ordered.map(function (code) {
          return '<option value="' + esc(code) + '">' + esc(optionText(segmentLabel(type, code), sCount.get(code))) + '</option>';
        }).join('');
        segSel.value = state.segment;
      }
      if (state.segment) bySegment = byVendor.filter(function (e) { return segBucket(type, e) === state.segment; });
    } else {
      state.segment = '';
      if (segWrap) segWrap.hidden = true;
    }

    /* 系列（受厂家 / 类型约束） */
    const fCount = new Map();
    for (const e of bySegment) {
      if (e.familyRaw) fCount.set(e.familyRaw, (fCount.get(e.familyRaw) || 0) + 1);
    }
    if (state.family && !fCount.has(state.family)) { state.family = ''; state.gen = ''; }
    const fams = orderedFamilies(type, bySegment, Array.from(fCount.keys()));
    const fSel = $('#filter-family');
    fSel.innerHTML = '<option value="">' + esc(t('allSeries')) + '</option>' + fams.map(function (f) {
      return '<option value="' + esc(f) + '">' + esc(optionText(familyLabel(type, f), fCount.get(f))) + '</option>';
    }).join('');
    fSel.value = state.family;

    /* 代（受厂家 + 类型 + 系列约束；SoC 只有 品牌 → 系列 → 型号 三级，无代） */
    const byFamily = state.family ? bySegment.filter(function (e) { return e.familyRaw === state.family; }) : bySegment;
    const genWrap = $('#gen-wrap');
    let byGen = byFamily;
    if (type === 'soc') {
      state.gen = '';
      if (genWrap) genWrap.hidden = true;
    } else {
      if (genWrap) genWrap.hidden = false;
      const gCount = new Map();
      for (const e of byFamily) {
        if (e.series) gCount.set(e.series, (gCount.get(e.series) || 0) + 1);
      }
      if (state.gen && !gCount.has(state.gen)) state.gen = '';
      const gens = orderedGens(byFamily, Array.from(gCount.keys()));
      const gSel = $('#filter-gen');
      if (gSel) {
        gSel.innerHTML = '<option value="">' + esc(t('allGens')) + '</option>' + gens.map(function (g) {
          return '<option value="' + esc(g) + '">' + esc(optionText(g, gCount.get(g))) + '</option>';
        }).join('');
        gSel.value = state.gen;
      }
      if (state.gen) byGen = byFamily.filter(function (e) { return e.series === state.gen; });
    }

    /* 发布状态（受前面条件约束） */
    let relCount = 0;
    for (const e of byGen) if (!e.unreleased) relCount++;
    const unrelCount = byGen.length - relCount;
    if (['', 'released', 'unreleased'].indexOf(state.status) < 0) state.status = '';
    const sSel = $('#filter-status');
    sSel.innerHTML =
      '<option value="">' + esc(optionText(t('allStatuses'), byGen.length)) + '</option>' +
      '<option value="released">' + esc(optionText(t('statusReleased'), relCount)) + '</option>' +
      '<option value="unreleased">' + esc(optionText(t('statusUnreleased'), unrelCount)) + '</option>';
    sSel.value = state.status;
  }

  /* ---------------- 筛选 + 排序 ---------------- */
  function compareEntries(a, b, col, dir) {
    let va = col.sort(a), vb = col.sort(b);
    const an = va === null || va === undefined || va === '' || (typeof va === 'number' && isNaN(va));
    const bn = vb === null || vb === undefined || vb === '' || (typeof vb === 'number' && isNaN(vb));
    if (an && bn) return 0;
    if (an) return 1;   // 空值始终排在最后
    if (bn) return -1;
    let r;
    if (col.numeric) {
      r = Number(va) - Number(vb);
    } else {
      r = cmpStr(String(va), String(vb));
      /* 默认按 厂家 → 系列 → 代 → 型号 的层级次序排列 */
      if (r === 0 && col.key === 'vendor') {
        r = cmpStr(a.product || '', b.product || '');
        if (r === 0) r = cmpStr(a.series || '', b.series || '');
        if (r === 0) r = cmpStr(a.nameLower || '', b.nameLower || '');
      }
    }
    return r * dir;
  }

  function getFiltered(type) {
    const all = state.built[type].list;
    const q = state.query.trim().toLowerCase();
    const toks = q ? q.split(/\s+/).filter(Boolean) : null;
    if (toks) ensureSearchIndex(type);
    let arr = all;
    if (state.vendor) {
      const v = state.vendor;
      arr = arr.filter(function (e) { return e.vendorName === v; });
    }
    if (state.segment && (type === 'cpu' || type === 'gpu')) {
      const sg = state.segment;
      arr = arr.filter(function (e) { return segBucket(type, e) === sg; });
    }
    if (state.family) {
      const f = state.family;
      arr = arr.filter(function (e) { return e.familyRaw === f; });
    }
    if (state.gen) {
      const g = state.gen;
      arr = arr.filter(function (e) { return e.series === g; });
    }
    if (state.status === 'released') arr = arr.filter(function (e) { return !e.unreleased; });
    else if (state.status === 'unreleased') arr = arr.filter(function (e) { return e.unreleased; });
    if (toks) {
      arr = arr.filter(function (e) {
        for (let i = 0; i < toks.length; i++) if (e.search.indexOf(toks[i]) < 0) return false;
        return true;
      });
    }
    const cols = TABLE_COLS[type];
    const st = state.sort[type];
    const col = cols.find(function (c) { return c.key === st.key; }) || cols[0];
    const dir = st.dir === 'asc' ? 1 : -1;
    return arr.slice().sort(function (a, b) { return compareEntries(a, b, col, dir); });
  }

  /* ---------------- 渲染：结果统计 + 按当前视图只渲染当前视图 ---------------- */
  function renderResultCount(type, total, count) {
    const rc = $('#result-count');
    const typeEsc = esc(TYPE_LABEL[type]);
    if (count === total) {
      rc.innerHTML = t('resultAll', { total: nf.format(total), type: typeEsc });
    } else {
      rc.innerHTML = t('resultFiltered', { total: nf.format(total), type: typeEsc, count: nf.format(count) });
    }
  }

  function renderTable() {
    const type = state.type;
    if (!state.built[type]) return;
    const all = state.built[type].list;
    const arr = getFiltered(type);
    renderResultCount(type, all.length, arr.length);
    /* 仅渲染当前可见视图，隐藏视图不重建 DOM */
    if (state.view === 'list') renderListView();
    else renderTableView(arr, all.length, arr.length);
  }

  function renderTableView(arr, total, count) {
    const type = state.type;
    const cols = TABLE_COLS[type];
    const pageSize = state.pageSize;
    const pages = Math.max(1, Math.ceil(count / pageSize));
    if (state.page > pages) state.page = pages;
    if (state.page < 1) state.page = 1;
    const start = (state.page - 1) * pageSize;
    const slice = arr.slice(start, start + pageSize);
    const st = state.sort[type];
    const cmpSet = new Set(state.compare[type].map(function (x) { return x.id; }));

    /* 表头 */
    let head = '<tr><th class="col-cmp" title="' + esc(t('compareColTitle')) + '" aria-label="' + esc(t('compareColTitle')) + '"><span class="cmp-head-ico">' + CMP_HEAD_SVG + '</span></th>';
    for (const c of cols) {
      const sorted = st.key === c.key;
      const cls = [];
      if (c.cls) cls.push(c.cls);
      if (c.sort) cls.push('sortable');
      if (sorted) { cls.push('sorted'); cls.push(st.dir === 'asc' ? 'sort-asc' : 'sort-desc'); }
      head += '<th class="' + cls.join(' ') + '"' + (c.sort ? ' data-sort="' + c.key + '"' : '') + ' scope="col" title="' + esc(t('sortTitle')) + '">' +
        '<span class="th-inner">' + esc(t(c.labelKey)) + (c.sort ? '<i class="sort-arrow" aria-hidden="true"></i>' : '') + '</span></th>';
    }
    head += '</tr>';
    $('#thead').innerHTML = head;

    /* 表体 */
    if (count) {
      let body = '';
      for (const e of slice) {
        const on = cmpSet.has(e.id);
        const lbl = on ? t('compareRemoveTitle') : t('compareAddTitle');
        body += '<tr data-id="' + esc(e.id) + '" tabindex="0" class="' + (on ? 'is-compared' : '') + '" aria-label="' + esc(e.name) + '">';
        body += '<td class="col-cmp"><button type="button" class="cmp-check' + (on ? ' is-on' : '') + '" data-cmp-toggle="' + esc(e.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + esc(lbl) + '" aria-label="' + esc(lbl) + '">' + CHECK_SVG + '</button></td>';
        for (const c of cols) {
          body += '<td' + (c.cls ? ' class="' + c.cls + '"' : '') + '>' + c.cell(e) + '</td>';
        }
        body += '</tr>';
      }
      $('#tbody').innerHTML = body;
    } else {
      $('#tbody').innerHTML = '';
    }
    $('#spec-table').style.display = count ? '' : 'none';
    $('#empty').hidden = count > 0;

    /* 分页 */
    const pager = $('#pager');
    if (!count) {
      pager.innerHTML = '';
    } else {
      const nums = pageNumbers(state.page, pages);
      const prevLbl = esc(t('pagerPrev')), nextLbl = esc(t('pagerNext'));
      let ph = '<button type="button" class="pager-btn" data-page="' + (state.page - 1) + '"' + (state.page <= 1 ? ' disabled' : '') + ' aria-label="' + prevLbl + '">‹</button>';
      for (const n of nums) {
        if (n === 'gap') ph += '<span class="pager-btn gap" aria-hidden="true">…</span>';
        else ph += '<button type="button" class="pager-btn' + (n === state.page ? ' is-active' : '') + '" data-page="' + n + '"' + (n === state.page ? ' aria-current="page"' : '') + '>' + n + '</button>';
      }
      ph += '<button type="button" class="pager-btn" data-page="' + (state.page + 1) + '"' + (state.page >= pages ? ' disabled' : '') + ' aria-label="' + nextLbl + '">›</button>';
      ph += '<span class="pager-info">' + esc(t('pagerInfo', { cur: state.page, pages: pages })) + '</span>';
      pager.innerHTML = ph;
    }
  }

  function pageNumbers(cur, total) {
    if (total <= 7) {
      const a = [];
      for (let i = 1; i <= total; i++) a.push(i);
      return a;
    }
    const set = new Set([1, total, cur - 1, cur, cur + 1]);
    if (cur <= 3) { set.add(2); set.add(3); set.add(4); }
    if (cur >= total - 2) { set.add(total - 1); set.add(total - 2); set.add(total - 3); }
    const sorted = Array.from(set).filter(function (n) { return n >= 1 && n <= total; }).sort(function (a, b) { return a - b; });
    const out = [];
    let prev = 0;
    for (const n of sorted) {
      if (prev && n - prev > 1) out.push('gap');
      out.push(n);
      prev = n;
    }
    return out;
  }

  /* ============================================================
     详情抽屉
     ============================================================ */
  function pairHero(a, b, unit) {
    const am = isBlank(a), bm = isBlank(b);
    if (am && bm) return DASH;
    let out;
    if (am) out = esc(trimNum(b));
    else if (bm) out = esc(trimNum(a));
    else out = esc(trimNum(a)) + '<span class="slash">/</span>' + esc(trimNum(b));
    return out + (unit ? ' <small>' + unit + '</small>' : '');
  }
  function unitHero(val, unit) {
    if (isBlank(val)) return DASH;
    return esc(trimNum(val)) + (unit ? ' <small>' + unit + '</small>' : '');
  }
  function variantKeySpecs(e, idx) {
    const d = e.variants[idx] || {};
    const row = e.list || {};
    if (e.type === 'cpu') {
      return [
        { label: t('heroCoresThreads'), value: pairHero(!isBlank(d.cores) ? d.cores : row.cores, d.threads, '') },
        { label: t('heroBaseBoost'), value: pairHero(posVal(!isBlank(d.core_clk) ? d.core_clk : row.core_clk), posVal(!isBlank(d.core_clk_boost) ? d.core_clk_boost : row.core_clk_max), 'MHz') },
        { label: t('heroTdp'), value: unitHero(d.tdp, 'W') },
        { label: t('heroProcess'), value: unitHero(d.fab, 'nm') }
      ];
    }
    if (e.type === 'gpu') {
      const info = gpuShaderInfo(d);
      let shaders = DASH;
      if (info.unified) shaders = info.count == null ? DASH : esc(nf.format(info.count));
      else if (info.px != null || info.vx != null) shaders = pairHero(info.px, info.vx, '');
      let mem;
      const memSize = memSizeText(d.memory_size);
      const memType = isBlank(d.memory_type) ? '' : String(d.memory_type).replace(/\s*;\s*/g, ' / ');
      if (!memSize && !memType) mem = DASH;
      else {
        mem = (memSize ? esc(memSize) : '—') +
          (memType ? ' <small>· ' + esc(memType) + '</small>' : '');
      }
      return [
        { label: t('heroShaders'), value: shaders },
        { label: t('heroCoreBoost'), value: pairHero(posVal(!isBlank(d.core_clk) ? d.core_clk : row.clock), posVal(d.core_clk_boost), 'MHz') },
        { label: t('heroMem'), value: mem },
        { label: t('heroTdp'), value: unitHero(d.tdp, 'W') }
      ];
    }
    return [
      { label: t('heroCoresThreads'), value: pairHero(!isBlank(d.num_cores) ? d.num_cores : row.cores, d.num_threads, '') },
      { label: t('heroClockMax'), value: pairHero(posVal(d.core_clk), posVal(d.core_clk_max), 'MHz') },
      { label: t('heroGpu'), value: isBlank(d.graphics_name) ? DASH : esc(d.graphics_name) },
      { label: t('heroProcess'), value: unitHero(d.fab, 'nm') }
    ];
  }

  function variantLabel(e, i) {
    const d = e.variants[i] || {};
    const parts = [];
    if (e.type === 'cpu') {
      if (!isBlank(d.tdp)) parts.push(trimNum(d.tdp) + ' W');
      if (!isBlank(d.core_clk)) parts.push(trimNum(d.core_clk) + ' MHz');
      if (!isBlank(d.core_clk_boost)) parts.push('↑ ' + trimNum(d.core_clk_boost));
    } else if (e.type === 'gpu') {
      if (!isBlank(d.tdp)) parts.push(trimNum(d.tdp) + ' W');
      if (!isBlank(d.core_clk)) parts.push(trimNum(d.core_clk) + ' MHz');
      if (!isBlank(d.core_clk_boost)) parts.push('↑ ' + trimNum(d.core_clk_boost));
      if (!isBlank(d.custom_variant)) parts.push(String(d.custom_variant));
    } else {
      if (!isBlank(d.num_cores)) parts.push(t('variantCoreUnit', { n: trimNum(d.num_cores) }));
      if (!isBlank(d.core_clk)) parts.push(trimNum(d.core_clk) + ' MHz');
      if (!isBlank(d.graphics_name)) parts.push(String(d.graphics_name));
    }
    const extra = parts.slice(0, 3).join(' · ');
    return t('variantPrefix') + ' ' + (i + 1) + (extra ? ' · ' + extra : '');
  }

  function buildDetailSections(e, d) {
    const type = e.type;
    const consumed = new Set(['id', 'id_cpu', 'id_gpu', 'id_soc', 'id_brand', 'id_serie', 'image_cpu', 'image_gpu', 'image_soc', 'image_author', 'name', 'launch', 'released']);
    const sections = [];
    const basic = [];
    function add(label, value, cls) { if (value) basic.push({ label: label, value: value, cls: cls || '' }); }

    add(t('fieldVendor'), vendorCell(e));
    if (e.product) add(t('fieldSeries'), esc(familyLabel(type, e.product)));
    if (e.series) add(t('fieldGen'), esc(e.series));
    const launchRaw = (e.list && !isBlank(e.list.launch)) ? e.list.launch : d.launch;
    const L = parseLaunch(launchRaw || '');
    const lt = launchText(L);
    add(t('fieldLaunch'), lt ? esc(lt) : DASH);
    if (!isBlank(d.released)) add(t('fieldStatus'), d.released === '1' ? esc(t('statusReleased')) : esc(t('statusUnreleased')));
    if (e.gflops) {
      if (!isBlank(e.gflops.gflops)) {
        add(t('fieldFp32'), esc(fmtDec(e.gflops.gflops)) + ' <span class="unit">GFLOPS</span>');
      }
      if (!isBlank(e.gflops.max_clock)) {
        add(t('fieldFp32Clock'), esc(trimNum(e.gflops.max_clock)) + ' <span class="unit">MHz</span>');
      }
    }
    if (basic.length) sections.push({ title: t('sectionOverview'), rows: basic });

    const groups = GROUPS[type] || [];
    for (const g of groups) {
      const rows = [];
      for (const key of g.keys) {
        consumed.add(key);
        const val = fieldValue(type, key, d);
        if (!val) continue;
        rows.push({ label: labelFor(type, key), value: val.html, cls: ((val.num ? 'num ' : '') + (val.long ? 'long' : '')).trim() });
      }
      if (rows.length) sections.push({ title: t(g.title), rows: rows });
    }

    const extraRows = [];
    for (const key in d) {
      if (consumed.has(key)) continue;
      const val = fieldValue(type, key, d);
      if (!val) continue;
      extraRows.push({ label: labelFor(type, key), value: val.html, cls: ((val.num ? 'num ' : '') + (val.long ? 'long' : '')).trim() });
    }
    if (extraRows.length) sections.push({ title: t('sectionExtra'), rows: extraRows });
    return sections;
  }

  function srcLabel(type) {
    return type === 'cpu' ? 'CPU-L' : (type === 'gpu' ? 'GPU-L' : 'SoC-L');
  }

  function renderDrawerCompareButton() {
    const btn = $('#drawer-compare');
    if (!btn) return;
    const e = state.currentEntry;
    if (!e) {
      btn.classList.remove('is-on');
      $('#drawer-compare-text').textContent = t('compareAdd');
      return;
    }
    const on = isCompared(e.type, e.id);
    btn.classList.toggle('is-on', on);
    btn.title = on ? t('compareRemoveTitle') : t('compareAddTitle');
    $('#drawer-compare-text').textContent = on ? t('compareAdded') : t('compareAdd');
  }

  function renderDrawer() {
    const e = state.currentEntry;
    if (!e) return;
    const idx = state.currentVariant;
    const d = e.variants[idx] || (e.variants[0] || {});

    $('#drawer-type').textContent = TYPE_LABEL[e.type] + (e.custom ? t('drawerCustom') : '');
    $('#drawer-title').textContent = e.name;

    const chips = [];
    chips.push('<span class="chip"><i class="vendor-dot" style="background:' + vendorColor(e.vendorName) + '"></i>' + esc(e.vendorName) + '</span>');
    if (e.product) chips.push('<span class="chip">' + esc(t('chipSeries')) + ' <b>' + esc(familyLabel(e.type, e.product)) + '</b></span>');
    if (e.series) chips.push('<span class="chip">' + esc(t('chipGen')) + ' <b>' + esc(e.series) + '</b></span>');
    const lt = launchText(e.launch);
    if (lt) chips.push('<span class="chip">' + esc(t('chipLaunch')) + ' <b>' + esc(lt) + '</b></span>');
    if (e.unreleased) chips.push('<span class="chip"><span class="status-pill">' + esc(t('statusUnreleased')) + '</span></span>');
    $('#drawer-chips').innerHTML = chips.join('');

    let html = '<div class="hero-grid">';
    const cards = variantKeySpecs(e, idx);
    for (const c of cards) {
      html += '<div class="hero-card"><div class="hc-label">' + esc(c.label) + '</div><div class="hc-value">' + c.value + '</div></div>';
    }
    html += '</div>';

    if (e.variants.length > 1) {
      html += '<div class="variants"><div class="variants-label">' + t('variantsLabel', { n: e.variants.length, i: idx + 1 }) + '</div><div class="variant-list">';
      for (let i = 0; i < e.variants.length; i++) {
        html += '<button type="button" class="variant-btn' + (i === idx ? ' is-active' : '') + '" data-variant="' + i + '">' + esc(variantLabel(e, i)) + '</button>';
      }
      html += '</div></div>';
    }

    const sections = buildDetailSections(e, d);
    for (const s of sections) {
      html += '<section class="spec-group"><h3>' + esc(s.title) + '</h3><dl class="spec-list">';
      for (const r of s.rows) {
        html += '<div class="spec-row"><dt>' + esc(r.label) + '</dt><dd' + (r.cls ? ' class="' + r.cls + '"' : '') + '>' + r.value + '</dd></div>';
      }
      html += '</dl></section>';
    }
    html += '<div class="drawer-note">' + esc(t('drawerNote', { type: srcLabel(e.type), custom: e.custom ? t('customRecord') : '' })) + '</div>';

    const body = $('#drawer-body');
    body.innerHTML = html;
    body.scrollTop = 0;
    renderDrawerCompareButton();
  }

  /* ---------------- 抽屉开关 ---------------- */
  let backdropTimer = null;
  function openDrawer(id, opts) {
    opts = opts || {};
    const built = state.built[state.type];
    if (!built) return;
    const e = built.byId.get(id);
    if (!e) return;
    state.currentEntry = e;
    state.currentVariant = 0;
    renderDrawer();
    const drawer = $('#drawer');
    const backdrop = $('#drawer-backdrop');
    if (backdropTimer) { clearTimeout(backdropTimer); backdropTimer = null; }
    backdrop.hidden = false;
    requestAnimationFrame(function () { backdrop.classList.add('is-open'); });
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
    state.drawerOpen = true;
    if (!opts.fromHash) {
      history.replaceState(null, '', '#' + state.type + '/' + encodeURIComponent(e.id));
    }
    try { $('#drawer-close').focus({ preventScroll: true }); } catch (err) { $('#drawer-close').focus(); }
  }
  function closeDrawer(opts) {
    opts = opts || {};
    if (!state.drawerOpen) return;
    const drawer = $('#drawer');
    const backdrop = $('#drawer-backdrop');
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    backdrop.classList.remove('is-open');
    document.body.classList.remove('drawer-open');
    state.drawerOpen = false;
    state.currentEntry = null;
    state.currentVariant = 0;
    if (backdropTimer) clearTimeout(backdropTimer);
    backdropTimer = setTimeout(function () { backdrop.hidden = true; backdropTimer = null; }, 240);
    if (!opts.fromHash) history.replaceState(null, '', '#' + state.type);
  }

  /* ============================================================
     多型号对比
     ============================================================ */
  function compareList(type) { return state.compare[type]; }
  function isCompared(type, id) {
    const list = state.compare[type];
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return true;
    return false;
  }
  function afterCompareChange() {
    const type = state.type;
    const list = state.compare[type];
    const map = new Map();
    list.forEach(function (it) { map.set(it.id, true); });
    const lblOn = t('compareRemoveTitle'), lblOff = t('compareAddTitle');
    /* 只更新当前可见视图中的勾选状态，隐藏视图在切换时重建 */
    if (state.view === 'table') {
      $$('#tbody tr[data-id]').forEach(function (tr) {
        const on = map.has(tr.dataset.id);
        tr.classList.toggle('is-compared', on);
        const btn = tr.querySelector('.cmp-check');
        if (btn) {
          btn.classList.toggle('is-on', on);
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
          const lbl = on ? lblOn : lblOff;
          btn.title = lbl;
          btn.setAttribute('aria-label', lbl);
        }
      });
    } else {
      $$('#browse-list .browse-model').forEach(function (row) {
        const on = map.has(row.dataset.id);
        const btn = row.querySelector('.list-action-btn');
        if (btn) {
          btn.classList.toggle('is-on', on);
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
          const lbl = on ? lblOn : lblOff;
          btn.title = lbl;
          btn.setAttribute('aria-label', lbl);
          btn.innerHTML = on ? CHECK_SVG : CMP_ICON_SVG;
        }
      });
    }
    renderDrawerCompareButton();
    renderTray();
    if (state.compareOpen) renderCompare();
  }
  function toggleCompare(id, vi) {
    const type = state.type;
    const list = state.compare[type];
    const idx = list.findIndex(function (x) { return x.id === id; });
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      if (list.length >= MAX_COMPARE) { toast(t('compareMax', { n: MAX_COMPARE })); return; }
      list.push({ id: id, vi: vi == null ? 0 : vi });
    }
    afterCompareChange();
  }
  function removeCompareAt(ci) {
    const type = state.type;
    const list = state.compare[type];
    if (ci < 0 || ci >= list.length) return;
    list.splice(ci, 1);
    if (state.compareOpen && list.length < 2) closeCompare();
    afterCompareChange();
  }
  function clearCompare() {
    state.compare[state.type] = [];
    if (state.compareOpen) closeCompare();
    afterCompareChange();
  }

  function renderTray() {
    const tray = $('#compare-tray');
    if (!tray) return;
    const type = state.type;
    const list = state.compare[type];
    if (!list.length) { tray.hidden = true; return; }
    const built = state.built[type];
    if (!built) { tray.hidden = true; return; }
    tray.hidden = false;
    $('#tray-count').textContent = list.length;
    $('#tray-items').innerHTML = list.map(function (it, i) {
      const e = built.byId.get(it.id);
      if (!e) return '';
      return '<span class="tray-chip"><b title="' + esc(e.name) + '">' + esc(e.name) + '</b><button type="button" data-tray-remove="' + i + '" title="' + esc(t('compareRemoveTitle')) + '" aria-label="' + esc(t('compareRemoveTitle')) + '">×</button></span>';
    }).join('');
    const openBtn = $('#tray-open');
    openBtn.disabled = list.length < 2;
    openBtn.textContent = list.length >= 2 ? t('compareOpenCount', { n: list.length }) : t('compareOpen');
    $('#tray-hint').textContent = list.length < 2 ? t('compareMinHint', { n: 2 - list.length }) : '';
  }

  function openCompare() {
    const list = state.compare[state.type];
    if (list.length < 2) { toast(t('compareMinHint', { n: Math.max(0, 2 - list.length) })); return; }
    state.compareOpen = true;
    renderCompare();
    const ov = $('#compare-overlay');
    ov.hidden = false;
    document.body.classList.add('compare-open');
    requestAnimationFrame(function () { ov.classList.add('is-open'); });
    try { $('#compare-close').focus({ preventScroll: true }); } catch (err) { $('#compare-close').focus(); }
  }
  function closeCompare() {
    if (!state.compareOpen) return;
    state.compareOpen = false;
    const ov = $('#compare-overlay');
    ov.classList.remove('is-open');
    setTimeout(function () { if (!state.compareOpen) ov.hidden = true; }, 180);
    document.body.classList.remove('compare-open');
  }

  function renderCompare() {
    const type = state.type;
    const list = state.compare[type];
    const built = state.built[type];
    const body = $('#compare-body');
    if (!built) { body.innerHTML = ''; return; }
    const items = [];
    for (const it of list) {
      const e = built.byId.get(it.id);
      if (!e) continue;
      const vi = Math.min(Math.max(0, it.vi || 0), Math.max(0, e.variants.length - 1));
      items.push({ entry: e, vi: vi, data: e.variants[vi] || {} });
    }
    if (!items.length) { body.innerHTML = ''; return; }

    $('#compare-sub').textContent = t('compareSub', { n: items.length });
    $('#compare-diff-only').checked = !!state.compareDiffOnly;
    const colCount = items.length;

    let html = '<table class="compare-table"><thead><tr><th class="ct-label">' + esc(t('compareTitle')) + '</th>';
    items.forEach(function (it, i) {
      const e = it.entry;
      let ctrls = '';
      if (e.variants.length > 1) {
        ctrls += '<select class="ct-variant" data-ct-variant="' + i + '" title="' + esc(t('variantPrefix')) + '">';
        for (let j = 0; j < e.variants.length; j++) {
          ctrls += '<option value="' + j + '"' + (j === it.vi ? ' selected' : '') + '>' + esc(variantLabel(e, j)) + '</option>';
        }
        ctrls += '</select>';
      }
      ctrls += '<button type="button" class="ct-remove" data-ct-remove="' + i + '">' + esc(t('compareRemove')) + '</button>';
      html += '<th class="ct-item"><div class="ct-head-inner"><span class="ct-vendor"><i class="vendor-dot" style="background:' + vendorColor(e.vendorName) + '"></i>' + esc(e.vendorName) + '</span><span class="ct-name">' + esc(e.name) + '</span><div class="ct-controls">' + ctrls + '</div></div></th>';
    });
    html += '</tr></thead><tbody>';

    function addRow(rows, label, vals) {
      if (vals.every(function (v) { return v === null || v === undefined || v === ''; })) return;
      if (state.compareDiffOnly && vals.every(function (v) { return v === vals[0]; })) return;
      rows.push({ label: label, vals: vals });
    }

    const sections = [];
    const ovRows = [];
    addRow(ovRows, t('fieldVendor'), items.map(function (it) { return vendorCell(it.entry); }));
    addRow(ovRows, t('fieldSeries'), items.map(function (it) { const p = it.entry.product; return p ? esc(familyLabel(type, p)) : null; }));
    addRow(ovRows, t('fieldGen'), items.map(function (it) { return it.entry.series ? esc(it.entry.series) : null; }));
    addRow(ovRows, t('fieldLaunch'), items.map(function (it) {
      const raw = (it.entry.list && !isBlank(it.entry.list.launch)) ? it.entry.list.launch : (it.data.launch || '');
      const txt = launchText(parseLaunch(raw));
      return txt ? esc(txt) : null;
    }));
    addRow(ovRows, t('fieldStatus'), items.map(function (it) {
      const rel = it.data.released;
      if (isBlank(rel)) return null;
      return esc(rel === '1' ? t('statusReleased') : t('statusUnreleased'));
    }));
    if (type === 'gpu') {
      addRow(ovRows, t('fieldFp32'), items.map(function (it) {
        const g = it.entry.gflops;
        if (g && !isBlank(g.gflops)) return esc(fmtDec(g.gflops)) + ' <span class="unit">GFLOPS</span>';
        return null;
      }));
    }
    if (ovRows.length) sections.push({ title: t('sectionOverview'), rows: ovRows });

    const groups = GROUPS[type] || [];
    for (const g of groups) {
      const rows = [];
      for (const key of g.keys) {
        const vals = items.map(function (it) {
          const v = fieldValue(type, key, it.data);
          return v ? v.html : null;
        });
        addRow(rows, labelFor(type, key), vals);
      }
      if (rows.length) sections.push({ title: t(g.title), rows: rows });
    }

    for (const sec of sections) {
      html += '<tr class="ct-group"><td colspan="' + (colCount + 1) + '">' + esc(sec.title) + '</td></tr>';
      for (const r of sec.rows) {
        const first = r.vals.find(function (v) { return v !== null && v !== undefined; });
        html += '<tr><td class="ct-label">' + esc(r.label) + '</td>';
        for (const v of r.vals) {
          const missing = v === null || v === undefined;
          const diff = !missing && first !== null && first !== undefined && v !== first;
          html += '<td class="ct-value' + (diff ? ' is-diff' : '') + '">' + (missing ? DASH : v) + '</td>';
        }
        html += '</tr>';
      }
    }
    html += '</tbody></table>';
    body.innerHTML = html;
  }

  /* ============================================================
     列表模式（厂家标签 → 类型 → 系列 → 代 → 型号 逐级下钻）
     与表格共用 state.query / vendor / segment / family / gen / status / page
     ============================================================ */
  function applyViewMode() {
    const isList = state.view === 'list';
    const lv = $('#list-view'), tv = $('#table-view');
    if (lv) lv.hidden = !isList;
    if (tv) tv.hidden = isList;
    document.body.dataset.view = state.view;
    $$('#view-toggle .view-btn').forEach(function (b) {
      const on = b.dataset.view === state.view;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function listScopeEntries(type) {
    const list = state.built[type].list;
    const q = state.query.trim().toLowerCase();
    const toks = q ? q.split(/\s+/).filter(Boolean) : null;
    const st = state.status;
    if (!toks && !st) return list;
    if (toks) ensureSearchIndex(type);
    return list.filter(function (e) {
      if (st === 'released' && e.unreleased) return false;
      if (st === 'unreleased' && !e.unreleased) return false;
      if (toks) {
        for (let i = 0; i < toks.length; i++) if (e.search.indexOf(toks[i]) < 0) return false;
      }
      return true;
    });
  }
  function countBy(arr, fn) {
    const m = new Map();
    for (const e of arr) {
      const k = fn(e);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }
  function listEmptyHtml() {
    return '<div class="empty"><div class="empty-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.6-3.6M8.5 11h5"></path></svg></div>' +
      '<p class="empty-title">' + esc(t('emptyTitle')) + '</p><p class="empty-sub">' + esc(t('emptySub')) + '</p>' +
      '<button type="button" class="btn-primary" data-list-reset>' + esc(t('emptyBtn')) + '</button></div>';
  }
  function browseRowHtml(kind, value, labelHtml, count) {
    return '<button type="button" class="browse-row" data-browse="' + kind + '" data-value="' + esc(value) + '">' +
      '<span class="browse-title">' + labelHtml + '</span>' +
      '<span class="browse-side"><span class="browse-count">' + nf.format(count) + '</span>' + CHEV_SVG + '</span></button>';
  }
  function renderListPager(total, pages) {
    const el = $('#list-pager');
    if (!el) return;
    if (!total || pages <= 1) { el.innerHTML = ''; return; }
    const nums = pageNumbers(state.page, pages);
    let ph = '<button type="button" class="pager-btn" data-list-page="' + (state.page - 1) + '"' + (state.page <= 1 ? ' disabled' : '') + ' aria-label="' + esc(t('pagerPrev')) + '">‹</button>';
    for (const n of nums) {
      if (n === 'gap') ph += '<span class="pager-btn gap" aria-hidden="true">…</span>';
      else ph += '<button type="button" class="pager-btn' + (n === state.page ? ' is-active' : '') + '" data-list-page="' + n + '"' + (n === state.page ? ' aria-current="page"' : '') + '>' + n + '</button>';
    }
    ph += '<button type="button" class="pager-btn" data-list-page="' + (state.page + 1) + '"' + (state.page >= pages ? ' disabled' : '') + ' aria-label="' + esc(t('pagerNext')) + '">›</button>';
    ph += '<span class="pager-info">' + esc(t('pagerInfo', { cur: state.page, pages: pages })) + '</span>';
    el.innerHTML = ph;
  }

  function renderListView() {
    const type = state.type;
    if (!state.built[type]) return;
    const lv = $('#list-view');
    if (!lv) return;
    const list = state.built[type].list;
    const isSeg = type === 'cpu' || type === 'gpu';
    const scope = listScopeEntries(type);
    const tabsEl = $('#vendor-tabs');
    const crumbsEl = $('#breadcrumb');
    const browse = $('#browse-list');
    const pagerEl = $('#list-pager');

    /* 厂家标签 */
    const vendors = orderedVendors(type, list);
    if (state.vendor && vendors.indexOf(state.vendor) < 0) state.vendor = '';
    const scopeVendorCounts = countBy(scope, function (e) { return e.vendorName; });
    if (tabsEl) {
      if (type === 'soc') {
        /* SoC-L 品牌较多，采用下拉选择（按品牌名 A→Z） */
        tabsEl.classList.add('is-select');
        tabsEl.innerHTML = '<select class="vendor-select" id="vendor-select" data-vendor-select aria-label="' + esc(t('filterVendor')) + '">' +
          vendors.map(function (v) {
            return '<option value="' + esc(v) + '"' + (state.vendor === v ? ' selected' : '') + '>' + esc(v.toUpperCase()) + '</option>';
          }).join('') + '</select>';
      } else {
        tabsEl.classList.remove('is-select');
        tabsEl.innerHTML = vendors.map(function (v) {
          const active = state.vendor === v;
          return '<button type="button" class="vendor-tab' + (active ? ' is-active' : '') + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" data-vendor-tab="' + esc(v) + '">' +
            esc(v) + '<span class="vt-count">' + nf.format(scopeVendorCounts.get(v) || 0) + '</span></button>';
        }).join('');
      }
    }

    /* 面包屑 */
    const crumbs = [{ key: 'root', label: t('allVendors') }];
    if (state.vendor) crumbs.push({ key: 'vendor', label: state.vendor });
    if (isSeg && state.segment) crumbs.push({ key: 'segment', label: segmentLabel(type, state.segment) });
    if (state.family) crumbs.push({ key: 'family', label: familyBucketLabel(type, state.family) });
    if (state.gen) crumbs.push({ key: 'gen', label: genBucketLabel(state.gen) });
    if (crumbsEl) {
      let ch = '';
      crumbs.forEach(function (c, i) {
        if (i > 0) ch += '<span class="crumb-sep" aria-hidden="true">›</span>';
        if (i === crumbs.length - 1) ch += '<span class="crumb current" aria-current="page">' + esc(c.label) + '</span>';
        else ch += '<button type="button" class="crumb-btn" data-crumb="' + c.key + '">' + esc(c.label) + '</button>';
      });
      ch += '<span class="crumb-sep" aria-hidden="true">›</span>';
      crumbsEl.innerHTML = ch;
    }

    /* 当前所处层级：CPU/GPU 为 厂家→类型→系列→代→型号；SoC 为 品牌→系列→型号 */
    let mode;
    const isSoc = type === 'soc';
    if (!state.vendor && !state.segment && !state.family && !state.gen) mode = 'vendors';
    else if (!isSoc && state.vendor && !state.segment && !state.family && !state.gen) mode = 'segments';
    else if (!state.family && !state.gen) mode = 'families';
    else if (!isSoc && !state.gen) mode = 'gens';
    else mode = 'models';

    /* 按当前路径收窄 */
    let pool = scope;
    if (state.vendor) pool = pool.filter(function (e) { return e.vendorName === state.vendor; });
    if (isSeg && state.segment) pool = pool.filter(function (e) { return segBucket(type, e) === state.segment; });
    if (state.family) pool = pool.filter(function (e) { return familyBucket(e) === state.family; });
    if (state.gen) pool = pool.filter(function (e) { return genBucket(e) === state.gen; });

    if (pagerEl) pagerEl.innerHTML = '';

    if (mode === 'vendors') {
      if (!pool.length) { browse.innerHTML = listEmptyHtml(); return; }
      const counts = countBy(pool, function (e) { return e.vendorName; });
      const arr = Array.from(counts.keys()).sort(function (a, b) { return counts.get(b) - counts.get(a) || cmpStr(a, b); });
      browse.innerHTML = '<div class="browse-box">' + arr.map(function (v) {
        return browseRowHtml('vendor', v, '<i class="vendor-dot" style="background:' + vendorColor(v) + '"></i>' + esc(v), counts.get(v));
      }).join('') + '</div>';
      return;
    }

    if (mode === 'segments') {
      if (!pool.length) { browse.innerHTML = listEmptyHtml(); return; }
      const counts = countBy(pool, function (e) { return segBucket(type, e); });
      const ordered = (SEG_ORDER[type] || []).filter(function (c) { return counts.has(c); });
      /* 有正式分类时不再展示“其他”兜底桶（如 AMD/Intel 的少量无系列数据行），与目录分类保持一致；
         若搜索命中只剩兜底桶条目，则仍显示，保证结果可达 */
      if (!ordered.length) {
        Array.from(counts.keys()).sort(cmpStr).forEach(function (c) { ordered.push(c); });
      }
      browse.innerHTML = '<div class="browse-box">' + ordered.map(function (code) {
        return browseRowHtml('segment', code, esc(segmentLabel(type, code)), counts.get(code));
      }).join('') + '</div>';
      return;
    }

    if (mode === 'families') {
      if (!pool.length) { browse.innerHTML = listEmptyHtml(); return; }
      const counts = countBy(pool, familyBucket);
      const arr = orderedFamilies(type, pool, Array.from(counts.keys()));
      browse.innerHTML = '<div class="browse-box">' + arr.map(function (key) {
        return browseRowHtml('family', key, esc(familyBucketLabel(type, key)), counts.get(key));
      }).join('') + '</div>';
      return;
    }

    if (mode === 'gens') {
      if (!pool.length) { browse.innerHTML = listEmptyHtml(); return; }
      const counts = countBy(pool, genBucket);
      const arr = orderedGens(pool, Array.from(counts.keys()));
      browse.innerHTML = '<div class="browse-box">' + arr.map(function (key) {
        return browseRowHtml('gen', key, esc(genBucketLabel(key)), counts.get(key));
      }).join('') + '</div>';
      return;
    }

    /* 叶子层：型号列表（按数据库 order_number 升序，同序按 id） */
    const sorted = pool.slice().sort(function (a, b) {
      return ((a.orderNum || 0) - (b.orderNum || 0)) || ((a.orderId || 0) - (b.orderId || 0)) || cmpStr(a.nameLower, b.nameLower);
    });
    const total = sorted.length;
    if (!total) { browse.innerHTML = listEmptyHtml(); return; }
    const pageSize = state.pageSize;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    if (state.page > pages) state.page = pages;
    if (state.page < 1) state.page = 1;
    const start = (state.page - 1) * pageSize;
    const slice = sorted.slice(start, start + pageSize);
    const cmpSet = new Set(state.compare[type].map(function (x) { return x.id; }));
    let html = '';
    for (const e of slice) {
      const on = cmpSet.has(e.id);
      const lbl = on ? t('compareRemoveTitle') : t('compareAddTitle');
      const subParts = [];
      if (e.subtitle) subParts.push(e.subtitle);
      if (e.vendorName) subParts.push(e.vendorName);
      const lt = launchText(e.launch);
      if (lt) subParts.push(lt);
      const pill = e.unreleased ? '<span class="status-pill" title="' + esc(t('statusPillTitle')) + '">' + esc(t('statusUnreleased')) + '</span>' : '';
      const badge = e.variants.length > 1
        ? '<span class="vbadge" title="' + esc(t('variantBadgeTitle', { n: e.variants.length })) + '">' + esc(t('variantBadge', { n: e.variants.length })) + '</span>'
        : '';
      html += '<div class="browse-model" data-id="' + esc(e.id) + '" tabindex="0" role="button" aria-label="' + esc(e.name) + '">' +
        '<div class="browse-model-main"><div class="browse-model-name"><span>' + esc(e.name) + '</span>' + badge + pill + '</div>' +
        (subParts.length ? '<div class="browse-model-sub">' + esc(subParts.join(' · ')) + '</div>' : '') + '</div>' +
        '<button type="button" class="list-action-btn' + (on ? ' is-on' : '') + '" data-cmp-toggle="' + esc(e.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + esc(lbl) + '" aria-label="' + esc(lbl) + '">' +
        (on ? CHECK_SVG : CMP_ICON_SVG) + '</button></div>';
    }
    browse.innerHTML = '<div class="browse-box">' + html + '</div>';
    renderListPager(total, pages);
  }

  /* ============================================================
     类型切换 / Hash
     ============================================================ */
  function syncTypeChrome() {
    document.body.dataset.type = state.type;
    $$('#tabs .tab').forEach(function (btn) {
      const on = btn.dataset.type === state.type;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function resetFilterState() {
    state.query = '';
    state.vendor = '';
    state.segment = '';
    state.family = '';
    state.gen = '';
    state.status = '';
    state.page = 1;
    const s = $('#search');
    if (s) s.value = '';
  }

  async function switchType(type, opts) {
    opts = opts || {};
    if (TYPES.indexOf(type) < 0) return;
    if (state.compareOpen) closeCompare();
    if (state.drawerOpen) closeDrawer({ fromHash: true });
    state.type = type;
    resetFilterState();
    syncTypeChrome();
    renderMeta();
    if (!opts.fromHash) history.replaceState(null, '', '#' + type);
    if (!state.built[type]) {
      showLoader(t('loadingDb', { type: TYPE_LABEL[type] }));
      try {
        await ensureBuilt(type);
      } catch (err) {
        showLoadError(err);
        return;
      }
      hideLoader();
    }
    if (state.view === 'list' && !state.vendor) state.vendor = defaultVendorFor(type);
    renderFilters();
    renderStats();
    renderTable();
    renderTray();
  }

  function parseHash() {
    let h = location.hash.replace(/^#\/?/, '');
    try { h = decodeURIComponent(h); } catch (err) { /* ignore */ }
    if (!h) return null;
    const i = h.indexOf('/');
    if (i < 0) return TYPES.indexOf(h) >= 0 ? { type: h, id: null } : null;
    const part = h.slice(0, i), id = h.slice(i + 1);
    if (TYPES.indexOf(part) < 0) return null;
    return { type: part, id: id || null };
  }

  /* ============================================================
     语言切换
     ============================================================ */
  function refreshLanguage() {
    applyStaticI18n();
    if (!state.built[state.type]) { $('#loader-text').textContent = t('loadingDefault'); return; }
    renderMeta();
    renderFilters();
    renderStats();
    renderTable();
    renderTray();
    if (state.drawerOpen) renderDrawer();
    if (state.compareOpen) renderCompare();
  }
  function setLanguage(next) {
    if (!I18n.setLang(next)) return;
    refreshLanguage();
  }

  /* ============================================================
     事件绑定
     ============================================================ */
  function bindEvents() {
    /* 主题切换 */
    $('#theme-toggle').addEventListener('click', function () {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('hwdb-theme', next); } catch (err) { /* ignore */ }
    });

    /* 语言切换（下拉框） */
    $('#lang-select').addEventListener('change', function (ev) {
      setLanguage(ev.target.value);
      ev.target.value = I18n.getLang();
    });

    /* 分类标签 */
    $('#tabs').addEventListener('click', function (ev) {
      const btn = ev.target.closest('.tab');
      if (!btn) return;
      switchType(btn.dataset.type);
    });

    /* 搜索 */
    let searchTimer = null;
    $('#search').addEventListener('input', function (ev) {
      const val = ev.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        state.query = val;
        state.page = 1;
        renderTable();
      }, 110);
    });

    /* 级联筛选 */
    $('#filter-vendor').addEventListener('change', function (ev) {
      state.vendor = ev.target.value;
      state.page = 1;
      renderFilters();
      renderTable();
    });
    $('#filter-segment').addEventListener('change', function (ev) {
      state.segment = ev.target.value;
      state.page = 1;
      renderFilters();
      renderTable();
    });
    $('#filter-family').addEventListener('change', function (ev) {
      state.family = ev.target.value;
      state.page = 1;
      renderFilters();
      renderTable();
    });
    $('#filter-gen').addEventListener('change', function (ev) {
      state.gen = ev.target.value;
      state.page = 1;
      renderTable();
    });
    $('#filter-status').addEventListener('change', function (ev) {
      state.status = ev.target.value;
      state.page = 1;
      renderTable();
    });
    function resetFilters() {
      resetFilterState();
      renderFilters();
      renderTable();
    }
    $('#reset-btn').addEventListener('click', resetFilters);
    $('#empty-reset').addEventListener('click', resetFilters);

    /* 每页条数 */
    $('#page-size').addEventListener('change', function (ev) {
      state.pageSize = Number(ev.target.value) || 50;
      state.page = 1;
      renderTable();
    });

    /* 视图切换：列表 / 表格 */
    $('#view-toggle').addEventListener('click', function (ev) {
      const btn = ev.target.closest('.view-btn');
      if (!btn) return;
      const next = btn.dataset.view;
      if (next !== 'list' && next !== 'table') return;
      if (state.view === next) return;
      state.view = next;
      try { localStorage.setItem('hwdb-view', next); } catch (err) { /* ignore */ }
      state.page = 1;
      applyViewMode();
      renderTable();
    });

    /* 列表模式：SoC 品牌下拉 */
    $('#vendor-tabs').addEventListener('change', function (ev) {
      const sel = ev.target && ev.target.closest ? ev.target.closest('[data-vendor-select]') : null;
      if (!sel) return;
      state.vendor = sel.value;
      state.segment = '';
      state.family = '';
      state.gen = '';
      state.page = 1;
      renderFilters();
      renderTable();
    });

    /* 列表模式：厂家标签 */
    $('#vendor-tabs').addEventListener('click', function (ev) {
      const btn = ev.target.closest('[data-vendor-tab]');
      if (!btn) return;
      const v = btn.dataset.vendorTab;
      if (state.vendor === v) return;
      state.vendor = v;
      state.segment = '';
      state.family = '';
      state.gen = '';
      state.page = 1;
      renderFilters();
      renderTable();
    });

    /* 列表模式：面包屑回退 */
    $('#breadcrumb').addEventListener('click', function (ev) {
      const btn = ev.target.closest('[data-crumb]');
      if (!btn) return;
      const key = btn.dataset.crumb;
      if (key === 'root') { state.vendor = ''; state.segment = ''; state.family = ''; state.gen = ''; }
      else if (key === 'vendor') { state.segment = ''; state.family = ''; state.gen = ''; }
      else if (key === 'segment') { state.family = ''; state.gen = ''; }
      else if (key === 'family') { state.gen = ''; }
      state.page = 1;
      renderFilters();
      renderTable();
    });

    /* 列表模式：分类下钻 / 型号打开详情 / 对比勾选 / 空状态重置 */
    $('#browse-list').addEventListener('click', function (ev) {
      const cmpBtn = ev.target.closest('[data-cmp-toggle]');
      if (cmpBtn) {
        ev.stopPropagation();
        toggleCompare(cmpBtn.dataset.cmpToggle);
        return;
      }
      const resetBtn = ev.target.closest('[data-list-reset]');
      if (resetBtn) {
        resetFilterState();
        renderFilters();
        renderTable();
        return;
      }
      const row = ev.target.closest('[data-browse]');
      if (row) {
        const kind = row.dataset.browse, val = row.dataset.value;
        if (kind === 'vendor') { state.vendor = val; state.segment = ''; state.family = ''; state.gen = ''; }
        else if (kind === 'segment') { state.segment = val; state.family = ''; state.gen = ''; }
        else if (kind === 'family') { state.family = val; state.gen = ''; }
        else if (kind === 'gen') { state.gen = val; }
        state.page = 1;
        renderFilters();
        renderTable();
        const panel = $('#panel');
        if (panel && panel.getBoundingClientRect) {
          const top = panel.getBoundingClientRect().top;
          if (top < 60) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
      const model = ev.target.closest('.browse-model[data-id]');
      if (model) openDrawer(model.dataset.id);
    });
    $('#browse-list').addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      if (ev.target.closest && ev.target.closest('[data-cmp-toggle]')) return;
      const model = ev.target.closest('.browse-model[data-id]');
      if (!model) return;
      ev.preventDefault();
      openDrawer(model.dataset.id);
    });
    $('#list-pager').addEventListener('click', function (ev) {
      const btn = ev.target.closest('button[data-list-page]');
      if (!btn || btn.disabled || btn.classList.contains('is-active')) return;
      const p = Number(btn.dataset.listPage);
      if (!Number.isFinite(p) || p < 1) return;
      state.page = p;
      renderTable();
      const panel = $('#panel');
      if (panel && panel.getBoundingClientRect) {
        const top = panel.getBoundingClientRect().top;
        if (top < 60) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });

    /* 表头排序 */
    $('#thead').addEventListener('click', function (ev) {
      const th = ev.target.closest('th[data-sort]');
      if (!th) return;
      const key = th.dataset.sort;
      const cols = TABLE_COLS[state.type];
      const col = cols.find(function (c) { return c.key === key; });
      if (!col || !col.sort) return;
      const st = state.sort[state.type];
      if (st.key === key) st.dir = st.dir === 'desc' ? 'asc' : 'desc';
      else { st.key = key; st.dir = col.numeric ? 'desc' : 'asc'; }
      state.page = 1;
      renderTable();
    });

    /* 行点击：对比勾选 / 打开详情 */
    $('#tbody').addEventListener('click', function (ev) {
      const cmpBtn = ev.target.closest('[data-cmp-toggle]');
      if (cmpBtn) {
        ev.stopPropagation();
        toggleCompare(cmpBtn.dataset.cmpToggle);
        return;
      }
      const tr = ev.target.closest('tr[data-id]');
      if (tr) openDrawer(tr.dataset.id);
    });
    $('#tbody').addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const tr = ev.target.closest('tr[data-id]');
      if (!tr) return;
      ev.preventDefault();
      openDrawer(tr.dataset.id);
    });

    /* 分页 */
    $('#pager').addEventListener('click', function (ev) {
      const btn = ev.target.closest('button[data-page]');
      if (!btn || btn.disabled || btn.classList.contains('is-active')) return;
      const p = Number(btn.dataset.page);
      if (!Number.isFinite(p) || p < 1) return;
      state.page = p;
      renderTable();
      const panel = $('#panel');
      const top = panel.getBoundingClientRect().top;
      if (top < 60) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    /* 抽屉关闭 / 变体 / 加入对比 */
    $('#drawer-close').addEventListener('click', function () { closeDrawer(); });
    $('#drawer-backdrop').addEventListener('click', function () { closeDrawer(); });
    $('#drawer-compare').addEventListener('click', function () {
      const e = state.currentEntry;
      if (!e) return;
      toggleCompare(e.id, state.currentVariant);
    });
    $('#drawer-body').addEventListener('click', function (ev) {
      const btn = ev.target.closest('.variant-btn');
      if (!btn) return;
      const i = Number(btn.dataset.variant);
      if (!Number.isFinite(i) || !state.currentEntry) return;
      state.currentVariant = i;
      const type = state.currentEntry.type;
      const list = state.compare[type];
      const item = list.find(function (x) { return x.id === state.currentEntry.id; });
      if (item) {
        item.vi = i;
        afterCompareChange();
      }
      renderDrawer();
    });

    /* 对比托盘 */
    $('#tray-items').addEventListener('click', function (ev) {
      const btn = ev.target.closest('[data-tray-remove]');
      if (!btn) return;
      removeCompareAt(Number(btn.dataset.trayRemove));
    });
    $('#tray-clear').addEventListener('click', function () { clearCompare(); });
    $('#tray-open').addEventListener('click', function () { openCompare(); });

    /* 对比弹层 */
    $('#compare-close').addEventListener('click', function () { closeCompare(); });
    $('#compare-clear-modal').addEventListener('click', function () {
      /* 清空后关闭对比弹层，保留托盘为空 */
      state.compare[state.type] = [];
      closeCompare();
      afterCompareChange();
    });
    $('#compare-overlay').addEventListener('click', function (ev) {
      if (ev.target === this) closeCompare();
    });
    $('#compare-diff-only').addEventListener('change', function (ev) {
      state.compareDiffOnly = !!ev.target.checked;
      renderCompare();
    });
    $('#compare-body').addEventListener('click', function (ev) {
      const btn = ev.target.closest('[data-ct-remove]');
      if (!btn) return;
      removeCompareAt(Number(btn.dataset.ctRemove));
    });
    $('#compare-body').addEventListener('change', function (ev) {
      const sel = ev.target.closest('[data-ct-variant]');
      if (!sel) return;
      const ci = Number(sel.dataset.ctVariant);
      const list = state.compare[state.type];
      if (!list[ci]) return;
      list[ci].vi = Number(sel.value) || 0;
      renderCompare();
      renderTray();
    });

    /* 全局键盘 */
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        if (state.compareOpen) { closeCompare(); return; }
        if (state.drawerOpen) { closeDrawer(); return; }
        return;
      }
      if (ev.key === '/' && !state.drawerOpen && !state.compareOpen) {
        const tgt = ev.target;
        const tag = tgt && tgt.tagName ? tgt.tagName.toUpperCase() : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (tgt && tgt.isContentEditable)) return;
        ev.preventDefault();
        $('#search').focus();
      }
    });

    /* hash 变化 */
    window.addEventListener('hashchange', async function () {
      const h = parseHash();
      if (!h) { if (state.drawerOpen) closeDrawer({ fromHash: true }); return; }
      if (h.type !== state.type) await switchType(h.type, { fromHash: true });
      if (h.id) openDrawer(h.id, { fromHash: true });
      else if (state.drawerOpen) closeDrawer({ fromHash: true });
    });
  }

  /* ============================================================
     启动
     ============================================================ */
  async function init() {
    /* 语言 */
    const browserLang = (typeof navigator !== 'undefined' && navigator.language) ? navigator.language : '';
    I18n.init(browserLang);
    populateLangSelect();
    try {
      const savedView = localStorage.getItem('hwdb-view');
      if (savedView === 'list' || savedView === 'table') state.view = savedView;
    } catch (err) { /* ignore */ }
    applyStaticI18n();

    const metaPromise = fetch('data/db_meta.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });

    const h = parseHash();
    state.type = (h && h.type) ? h.type : 'cpu';
    syncTypeChrome();
    bindEvents();
    applyViewMode();

    showLoader(t('loadingDb', { type: TYPE_LABEL[state.type] }));
    try {
      await ensureBuilt(state.type);
    } catch (err) {
      showLoadError(err);
      return;
    }
    hideLoader();
    state.meta = await metaPromise;
    /* 列表模式首次进入：默认选中第一个厂家，直接展示分类列表；深链打开详情时定位到对应厂家 */
    if (h && h.id && !state.vendor) {
      const target = state.built[state.type].byId.get(h.id);
      if (target) state.vendor = target.vendorName;
    }
    if (state.view === 'list' && !state.vendor) state.vendor = defaultVendorFor(state.type);
    renderMeta();
    renderFilters();
    renderStats();
    renderTable();
    renderTray();

    if (h && h.id) openDrawer(h.id, { fromHash: true });

    /* 其余数据库改为切换标签时按需加载，避免首屏额外下载 / 解析 / 构建 */
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
