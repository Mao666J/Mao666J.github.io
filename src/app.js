import {
  ATTENTION_CATEGORY,
  CATEGORY_MAP,
  TAG_GROUPS,
  createTagCatalog,
} from './tags.js';
import {
  COMMENT_LENGTHS,
  COMMENT_SALUTATIONS,
  COMMENT_TONES,
  countCommentChars,
  generateComment,
  isCommentOptionValue,
  normalizeCommentOptions,
} from './comment.js';
import { createDemoState } from './seed.js';
import {
  NOTE_MAX_LENGTH,
  MANUAL_COMMENT_MAX_LENGTH,
  TAG_ADVICE_MAX_LENGTH,
  TAG_LABEL_MAX_LENGTH,
  TAG_PHRASE_MAX_LENGTH,
  blankState,
  buildBackup,
  cleanManualComment,
  cleanLine,
  cleanNote,
  cleanTagText,
  dateKey,
  findNewRosterEntries,
  formatBackupDate,
  formatClock,
  formatDayLabel,
  formatTodayLine,
  getAttentionRanking,
  getStudentRecords,
  getStudentStats,
  loadStoredState,
  makeStudent,
  newId,
  normalizeStudentNo,
  parseBackup,
  parseRoster,
  persistState,
  sortRecordsNewestFirst,
  sortStudents,
} from './core.js';
import { buildCommentBlocks, buildCsv, buildTxt } from './export.js';

/* -------------------------------------------------------------------------- */
/*                                  全局状态                                  */
/* -------------------------------------------------------------------------- */

const app = document.getElementById('app');
const sheet = document.getElementById('sheet');
const toastRegion = document.getElementById('toast-region');
const backupFileInput = document.getElementById('backupFile');

const stored = loadStoredState();
const isFirstRun = !stored;
let state = stored || createDemoState();
if (isFirstRun) persistState(state);
let catalog = createTagCatalog(state.tagLibrary);

function rebuildCatalog() {
  catalog = createTagCatalog(state.tagLibrary);
}

const ui = {
  search: '',
  sort: 'order',
  attentionExpanded: false,
  detailCategory: {},
  commentEditing: null,
  history: { query: '', category: 'all' },
  batch: { selected: [], tags: [], category: 'learning', note: '' },
  lastQuickRecordId: null,
  toastTimer: null,
  route: null,
};

let sheetCtx = null;

const SORT_LABELS = {
  order: '名单顺序',
  name: '按姓名',
  records: '按记录数',
};

const SORT_OPTIONS = [
  { id: 'order', title: '名单顺序', desc: '按导入时的顺序，最贴近点名册' },
  { id: 'name', title: '按姓名', desc: '按姓名拼音从 A 到 Z 排列' },
  { id: 'records', title: '按记录数', desc: '记录最多的学生排在前面' },
];

const BATCH_PRESETS = [
  { id: 'morning', label: '早读', tags: ['learning::早读认真'] },
  { id: 'hygiene', label: '卫生', tags: ['moral::讲究卫生'] },
  { id: 'sports', label: '运动会', tags: ['activity::运动出色', 'activity::团结协作'] },
];

const AVATAR_TONES = [
  { bg: '#fbe7de', fg: '#ad583f' },
  { bg: '#e7f0e9', fg: '#4d7a63' },
  { bg: '#e9eff6', fg: '#4b708f' },
  { bg: '#f7eedd', fg: '#976c2d' },
  { bg: '#f0eaf7', fg: '#765794' },
  { bg: '#fbe9ee', fg: '#a5536b' },
];

/* -------------------------------------------------------------------------- */
/*                                  小工具                                    */
/* -------------------------------------------------------------------------- */

const ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPE_MAP[char]);
}

function icon(name, extraClass = '') {
  return `<svg class="icon${extraClass ? ` ${extraClass}` : ''}" aria-hidden="true"><use href="#${name}"></use></svg>`;
}

function logoMark(large = false) {
  return `<span class="brand-mark${large ? ' brand-mark--large' : ''}"><svg class="icon icon--logo" viewBox="0 0 32 32" aria-hidden="true"><use href="#i-message-heart"></use></svg></span>`;
}

function hashString(value) {
  let hash = 0;
  for (const char of String(value)) {
    hash = (Math.imul(hash, 31) + char.codePointAt(0)) >>> 0;
  }
  return hash;
}

function avatarHTML(name, id, size = 44) {
  const safeName = String(name || '?').trim() || '?';
  const initial = ([...safeName][0] || '?').toUpperCase();
  const tone = AVATAR_TONES[hashString(id || safeName) % AVATAR_TONES.length];
  return `<span class="avatar avatar--${size}" style="--avatar-bg:${tone.bg};--avatar-fg:${tone.fg}" aria-hidden="true">${esc(initial)}</span>`;
}

function getStudentById(id) {
  return state.students.find((student) => student.id === id) || null;
}

function getRecordById(id) {
  return state.records.find((record) => record.id === id) || null;
}

function tagsFromKeys(keys) {
  return [...keys]
    .map((key) => catalog.getTagByKey(key))
    .filter(Boolean)
    .sort((a, b) => a.order - b.order)
    .map((tag) => ({ category: tag.category, label: tag.label }));
}

/* -------------------------------------------------------------------------- */
/*                                  评语状态                                   */
/* -------------------------------------------------------------------------- */

function getDefaultCommentOptions() {
  return normalizeCommentOptions(state.settings?.commentDefaults);
}

/** 读取某位学生当前生效的评语配置；未单独设置过时继承默认样式。 */
function getEffectiveCommentConfig(studentId) {
  const stored = state.commentConfigs?.[studentId] || {};
  const defaults = getDefaultCommentOptions();
  return {
    ...normalizeCommentOptions({
      tone: isCommentOptionValue('tone', stored.tone) ? stored.tone : defaults.tone,
      length: isCommentOptionValue('length', stored.length) ? stored.length : defaults.length,
      salutation: isCommentOptionValue('salutation', stored.salutation) ? stored.salutation : defaults.salutation,
    }),
    variant: Math.max(0, Math.trunc(Number(stored.variant) || 0)),
    manualText: typeof stored.manualText === 'string' && stored.manualText ? stored.manualText : null,
    manualUpdatedAt: stored.manualUpdatedAt || null,
  };
}

/** 只保存这位学生自己的覆盖项（variant / manualText / 明确指定的样式），其余继续继承默认值。 */
function ensureCommentConfig(studentId) {
  if (!state.commentConfigs || typeof state.commentConfigs !== 'object') state.commentConfigs = {};
  if (!state.commentConfigs[studentId] || typeof state.commentConfigs[studentId] !== 'object') {
    state.commentConfigs[studentId] = { variant: 0, manualText: null };
  }
  const config = state.commentConfigs[studentId];
  for (const field of ['tone', 'length', 'salutation']) {
    if (field in config && !isCommentOptionValue(field, config[field])) delete config[field];
  }
  config.variant = Math.max(0, Math.trunc(Number(config.variant) || 0));
  if (typeof config.manualText !== 'string' || !config.manualText) config.manualText = null;
  return config;
}

function generateAutoComment(student, records, config) {
  return generateComment({
    student,
    records,
    settings: state.settings,
    variant: config.variant,
    options: config,
    catalog,
  });
}

/** 当前展示的评语：手动修改优先，否则实时生成。 */
function getCurrentComment(student, records) {
  const config = getEffectiveCommentConfig(student.id);
  if (config.manualText !== null) return { text: config.manualText, config, isManual: true };
  return { text: generateAutoComment(student, records, config), config, isManual: false };
}

/**
 * 评语样式分组按钮，学生档案卡片与设置页的默认样式共用同一套渲染。
 * actionPrefix: comment-style（逐人设置）| default-style（默认样式）
 */
function renderStyleControls({ options, actionPrefix, studentId = null, disabled = false }) {
  const groups = [
    { field: 'tone', label: '语气', items: COMMENT_TONES },
    { field: 'length', label: '篇幅', items: COMMENT_LENGTHS },
    { field: 'salutation', label: '称呼', items: COMMENT_SALUTATIONS },
  ];
  const rows = groups
    .map(
      (group) => `<div class="control-row">
        <span class="control-label">${group.label}</span>
        <div class="segmented" role="group" aria-label="${group.label}">
          ${group.items
            .map((item) => {
              const active = options[group.field] === item.id;
              return `<button type="button" class="seg-btn${active ? ' is-active' : ''}" aria-pressed="${active}" ${disabled ? 'disabled' : ''} data-action="${actionPrefix}-${group.field}" data-value="${item.id}"${studentId ? ` data-id="${esc(studentId)}"` : ''} title="${esc(item.description || '')}">${esc(item.label)}</button>`;
            })
            .join('')}
        </div>
      </div>`,
    )
    .join('');
  return `<div class="comment-controls" aria-label="评语样式">${rows}</div>`;
}

function prettyRecordTime(iso, now = new Date()) {
  const date = new Date(iso);
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((dayStart - targetStart) / 86400000);
  const hm = formatClock(iso);
  if (diffDays === 0) return `今天 ${hm}`;
  if (diffDays === 1) return `昨天 ${hm}`;
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日 ${hm}`;
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${hm}`;
}

function saveState() {
  const ok = persistState(state);
  if (!ok) {
    showToast('保存失败：浏览器本地存储不可用，请检查设置');
  }
  return ok;
}

function navigate(hash) {
  if (location.hash === hash) {
    render();
  } else {
    location.hash = hash;
  }
}

function goHomeWithToast(message, actions = []) {
  closeSheet();
  if (!location.hash || location.hash === '#/home') {
    render();
  } else {
    location.hash = '#/home';
  }
  showToast(message, actions);
}

function resetBatch() {
  ui.batch = { selected: [], tags: [], category: 'learning', note: '' };
}

function resetTransientUi() {
  ui.search = '';
  ui.sort = 'order';
  ui.attentionExpanded = false;
  ui.detailCategory = {};
  ui.commentEditing = null;
  ui.history = { query: '', category: 'all' };
  resetBatch();
  ui.lastQuickRecordId = null;
}

/* -------------------------------------------------------------------------- */
/*                                  主题切换                                  */
/* -------------------------------------------------------------------------- */

function isDarkTheme() {
  return state.settings?.theme === 'dark';
}

function applyTheme() {
  const theme = isDarkTheme() ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#111713' : '#F6F1E8');
}

function themeToggleButtonHTML() {
  const dark = isDarkTheme();
  const label = dark ? '切换到白天模式' : '切换到黑夜模式';
  return `<button type="button" class="icon-btn theme-btn" data-action="toggle-theme" aria-label="${label}" title="${label}">${icon(dark ? 'i-sun' : 'i-moon')}</button>`;
}

function toggleThemeSetting() {
  state.settings.theme = isDarkTheme() ? 'light' : 'dark';
  applyTheme();
  saveState();
  render({ keepScroll: true });
  showToast(state.settings.theme === 'dark' ? '已切换到黑夜模式' : '已切换到白天模式');
}

/* -------------------------------------------------------------------------- */
/*                                   路由                                     */
/* -------------------------------------------------------------------------- */

function parseRoute() {
  const raw = (location.hash || '#/home').replace(/^#\/?/, '');
  const [head, ...rest] = raw.split('/');
  if (head === 'student' && rest.length) {
    try {
      return { name: 'student', id: decodeURIComponent(rest.join('/')) };
    } catch {
      return { name: 'home' };
    }
  }
  if (['home', 'history', 'batch', 'library', 'settings'].includes(head)) return { name: head };
  return { name: 'home' };
}

function render({ keepScroll = false } = {}) {
  const route = parseRoute();
  ui.route = route;
  applyTheme();

  const isDetail = route.name === 'student';
  app.classList.toggle('app-shell--detail', isDetail);
  app.dataset.motion = keepScroll ? 'none' : 'in';

  let html;
  if (route.name === 'home') html = renderHome();
  else if (route.name === 'student') html = renderStudent(route.id);
  else if (route.name === 'history') html = renderHistory();
  else if (route.name === 'batch') html = renderBatch();
  else if (route.name === 'library') html = renderLibrary();
  else html = renderSettings();

  app.innerHTML = html;
  toastRegion.classList.toggle('has-tabbar', !isDetail);
  document.title =
    route.name === 'student'
      ? `${getStudentById(route.id)?.name || '学生档案'} · 小满评语`
      : route.name === 'history'
        ? '记录历史 · 小满评语'
        : route.name === 'batch'
          ? '批量记录 · 小满评语'
          : route.name === 'library'
            ? '词库管理 · 小满评语'
            : route.name === 'settings'
              ? '设置 · 小满评语'
              : '小满评语 · 学生评语助手';

  if (keepScroll) {
    const y = window.scrollY;
    requestAnimationFrame(() => window.scrollTo(0, y));
  } else {
    window.scrollTo(0, 0);
  }
}

function renderTopbar({ action = '' } = {}) {
  return `<header class="topbar">
    <a class="brand" href="#/home" aria-label="小满评语首页">${logoMark()}<span class="brand-name">小满评语</span></a>
    <div class="topbar-actions">${themeToggleButtonHTML()}${action}</div>
  </header>`;
}

function renderTabbar(active) {
  const tabs = [
    { id: 'home', label: '首页', icon: 'i-home', href: '#/home' },
    { id: 'history', label: '记录', icon: 'i-history', href: '#/history' },
    { id: 'batch', label: '批量', icon: 'i-batch', href: '#/batch' },
    { id: 'library', label: '词库', icon: 'i-tag', href: '#/library' },
    { id: 'settings', label: '设置', icon: 'i-settings', href: '#/settings' },
  ];
  return `<nav class="tabbar" aria-label="主导航">
    ${tabs
      .map(
        (tab) => `<a class="tab${active === tab.id ? ' is-active' : ''}" href="${tab.href}" ${active === tab.id ? 'aria-current="page"' : ''}>
          ${icon(tab.icon)}<span>${tab.label}</span>
        </a>`,
      )
      .join('')}
  </nav>`;
}

/* -------------------------------------------------------------------------- */
/*                                   首页                                     */
/* -------------------------------------------------------------------------- */

function filteredRosterStudents() {
  const keyword = ui.search.trim().toLowerCase();
  const list = sortStudents(state.students, state.records, ui.sort);
  if (!keyword) return list;
  return list.filter((student) => student.name.toLowerCase().includes(keyword));
}

function rosterCountText() {
  const keyword = ui.search.trim();
  if (keyword) return `找到 ${filteredRosterStudents().length} 位学生`;
  const recorded = new Set(state.records.map((record) => record.studentId)).size;
  return `共 ${state.students.length} 人 · 已记录 ${recorded} 人`;
}

function renderStudentRow(student) {
  const stats = getStudentStats(state.records, student.id, catalog);
  const meta = [];
  if (student.studentNo) meta.push(`学号 ${esc(student.studentNo)}`);
  if (stats.attentionCount) meta.push(`<span class="is-warn">留意 ${stats.attentionCount} 次</span>`);
  const sub = meta.length ? meta.join(' · ') : '还没有填写学号';
  const count = stats.recordCount;
  return `<a class="student-row" href="#/student/${encodeURIComponent(student.id)}">
    ${avatarHTML(student.name, student.id, 44)}
    <span class="student-main">
      <span class="student-name-line"><span class="student-name">${esc(student.name)}</span></span>
      <span class="student-sub">${sub}</span>
    </span>
    <span class="student-side">
      <span class="count-pill${count === 0 ? ' is-zero' : ''}">${count ? `${count} 条` : '未记录'}</span>
      ${icon('i-chevron-right', 'row-chevron')}
    </span>
  </a>`;
}

function renderRosterResults() {
  const list = filteredRosterStudents();
  if (!list.length) {
    return `<div class="empty-state empty-state--search">
      <span class="empty-state__icon">${icon('i-search')}</span>
      <h3 class="empty-state__title">没有找到这位同学</h3>
      <p class="empty-state__text">没有名字包含「${esc(ui.search.trim())}」的学生，换个关键词试试。</p>
    </div>`;
  }
  return `<div class="roster-list">${list.map(renderStudentRow).join('')}</div>`;
}

function refreshRoster() {
  const results = document.getElementById('rosterResults');
  if (!results) return;
  results.innerHTML = renderRosterResults();
  const countEl = document.getElementById('roster-count');
  if (countEl) countEl.textContent = rosterCountText();
  const clearBtn = document.getElementById('rosterClear');
  if (clearBtn) clearBtn.hidden = !ui.search;
}

function renderAttentionCard(attention) {
  const visible = ui.attentionExpanded ? attention : attention.slice(0, 3);
  const head = `<div class="attention-head">
    <div class="attention-title">
      <span class="attention-icon">${icon('i-bell')}</span>
      <div><h2 id="attentionHeading">需要关注</h2><p>按留意项出现次数排序</p></div>
    </div>
    ${attention.length ? `<span class="attention-total">${attention.length} 人</span>` : ''}
  </div>`;

  if (!attention.length) {
    return `<section class="attention-card" aria-labelledby="attentionHeading">
      ${head}
      <div class="attention-empty">${icon('i-sparkles')}<span>暂时没有需要特别留意的记录，每个孩子都在慢慢发光。</span></div>
    </section>`;
  }

  const rows = visible
    .map(
      (item) => `<a class="attention-row" href="#/student/${encodeURIComponent(item.student.id)}">
        ${avatarHTML(item.student.name, item.student.id, 40)}
        <span class="attention-info">
          <span class="attention-name">${esc(item.student.name)}</span>
          <span class="attention-tags">${esc(item.topTags.slice(0, 2).join('、'))}${item.topTags.length > 2 ? ' 等' : ''}</span>
        </span>
        <span class="attention-count"><strong>${item.count}</strong> 次</span>
        ${icon('i-chevron-right', 'row-chevron')}
      </a>`,
    )
    .join('');

  const more =
    attention.length > 3
      ? `<button type="button" class="attention-more${ui.attentionExpanded ? ' is-open' : ''}" data-action="toggle-attention" aria-expanded="${ui.attentionExpanded}">
          ${ui.attentionExpanded ? '收起' : `展开全部 ${attention.length} 人`}${icon('i-chevron-down')}
        </button>`
      : '';

  return `<section class="attention-card" aria-labelledby="attentionHeading">${head}<div class="attention-list">${rows}</div>${more}</section>`;
}

function emptyHomeArt() {
  return `<svg class="empty-art" viewBox="0 0 260 190" aria-hidden="true">
    <defs>
      <linearGradient id="eh-card" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#FFFDF9"/><stop offset="1" stop-color="#F5EDE1"/>
      </linearGradient>
      <linearGradient id="eh-coral" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#F09272"/><stop offset="1" stop-color="#DA6345"/>
      </linearGradient>
      <linearGradient id="eh-leaf" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#A8CDB2"/><stop offset="1" stop-color="#5F8B74"/>
      </linearGradient>
    </defs>
    <ellipse cx="130" cy="174" rx="88" ry="10" fill="#DCCFBD" opacity=".5"/>
    <circle cx="207" cy="42" r="22" fill="#F7DAAE" opacity=".7"/>
    <circle cx="207" cy="42" r="9" fill="#F0BD73" opacity=".65"/>
    <g transform="rotate(-4 128 98)">
      <rect x="46" y="28" width="160" height="126" rx="25" fill="url(#eh-card)" stroke="#E8D9C9" stroke-width="2"/>
      <rect x="69" y="55" width="46" height="8" rx="4" fill="#E6D5C3"/>
      <rect x="69" y="73" width="82" height="8" rx="4" fill="#EFE4D7"/>
      <rect x="69" y="91" width="61" height="8" rx="4" fill="#EFE4D7"/>
      <rect x="69" y="111" width="46" height="21" rx="10.5" fill="#FBE4DB"/>
      <circle cx="80" cy="121.5" r="3.6" fill="#E16B4F"/>
    </g>
    <g transform="translate(154 88)">
      <path d="M2 27C22 25 35 12 37-9c6 21-5 43-35 51Z" fill="url(#eh-leaf)"/>
      <path d="M6 28C12 13 22 4 36 0 26 14 17 24 6 28Z" fill="#C1DCBF" opacity=".9"/>
      <path d="M8 70 1 86l19-12Z" fill="#D76143"/>
      <rect x="-14" y="26" width="74" height="46" rx="17" fill="url(#eh-coral)"/>
      <path d="M22 61s-8-5-8-10.5a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3C30 56 22 61 22 61Z" fill="#FFF8EF"/>
    </g>
    <path d="M35 36c.7 5.8 3.2 8.3 9 9-5.8.7-8.3 3.2-9 9-.7-5.8-3.2-8.3-9-9 5.8-.7 8.3-3.2 9-9Z" fill="#E3A14C" opacity=".85"/>
    <path d="M226 99c.4 3.7 2 5.3 5.7 5.7-3.7.4-5.3 2-5.7 5.7-.4-3.7-2-5.3-5.7-5.7 3.7-.4 5.3-2 5.7-5.7Z" fill="#D8A65D" opacity=".8"/>
    <circle cx="33" cy="88" r="4" fill="#EBC2A6" opacity=".8"/>
  </svg>`;
}

function renderEmptyHome() {
  return `${renderTopbar({ action: `<button type="button" class="icon-btn" data-action="open-import" aria-label="导入班级名单">${icon('i-plus')}</button>` })}
    <main class="page empty-home">
      <section class="home-heading">
        <p class="overline">${esc(formatTodayLine())}</p>
        <div class="title-row"><h1>${esc(state.classInfo.name || '我的班级')}</h1></div>
        <p class="subtitle">今天，也来看看孩子们的闪光点。</p>
      </section>
      <section class="empty-card">
        ${emptyHomeArt()}
        <h2 class="empty-title">先认识一下班里的孩子们吧</h2>
        <p class="empty-text">粘贴一份班级名单，就能开始记录他们的闪光点。点词即记，评语会跟着一起长大。</p>
        <div class="empty-actions">
          <button type="button" class="primary-btn" data-action="open-import">${icon('i-plus')}导入班级名单</button>
          <button type="button" class="ghost-btn" data-action="restore-demo-quick">${icon('i-sparkles')}先看看示例班级</button>
        </div>
      </section>
    </main>
    ${renderTabbar('home')}`;
}

function renderHome() {
  if (!state.students.length) return renderEmptyHome();

  const attention = getAttentionRanking(state.students, state.records, catalog);
  return `${renderTopbar({
    action: `<button type="button" class="icon-btn" data-action="open-class-export" aria-label="导出全班评语" title="导出全班评语">${icon('i-download')}</button><button type="button" class="icon-btn" data-action="open-import" aria-label="导入班级名单" title="导入班级名单">${icon('i-plus')}</button>`,
  })}
    <main class="page home-page">
      <section class="home-heading">
        <p class="overline">${esc(formatTodayLine())}</p>
        <div class="title-row">
          <h1>${esc(state.classInfo.name)}</h1>
          ${
            state.isDemo
              ? `<button type="button" class="demo-chip" data-action="open-import" aria-label="当前为示例班级，点击导入自己的名单">示例班级</button>`
              : ''
          }
        </div>
        <p class="subtitle">今天，也来看看孩子们的闪光点。</p>
      </section>

      ${renderAttentionCard(attention)}

      <section class="roster-section" aria-labelledby="rosterHeading">
        <div class="section-head">
          <div>
            <h2 id="rosterHeading">班级名单</h2>
            <p id="roster-count">${esc(rosterCountText())}</p>
          </div>
          <button type="button" class="sort-button" data-action="open-sort" aria-label="切换名单排序方式">
            ${icon('i-sort')}<span>${SORT_LABELS[ui.sort]}</span>${icon('i-chevron-down', 'chev')}
          </button>
        </div>
        <div class="search-box">
          ${icon('i-search')}
          <input id="rosterSearch" type="search" value="${esc(ui.search)}" placeholder="搜索学生姓名" aria-label="按姓名搜索学生" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" />
          <button type="button" id="rosterClear" class="search-clear" data-action="clear-roster-search" aria-label="清除搜索" ${ui.search ? '' : 'hidden'}>${icon('i-close')}</button>
        </div>
        <div id="rosterResults">${renderRosterResults()}</div>
      </section>
    </main>
    ${renderTabbar('home')}`;
}

/* -------------------------------------------------------------------------- */
/*                                  学生档案                                  */
/* -------------------------------------------------------------------------- */

function renderTagPill(rawTag) {
  const tag = catalog.resolveTag(rawTag);
  return `<span class="tag-pill" data-cat="${esc(tag.category)}"><span class="tag-dot"></span>${esc(tag.label)}</span>`;
}

function renderRecordItem(record, { showStudent = false } = {}) {
  const student = getStudentById(record.studentId);
  const whoName = student?.name || '未知学生';
  const top = showStudent
    ? `<div class="record-person">
        ${avatarHTML(whoName, student?.id || whoName, 34)}
        <div class="record-who">
          <strong>${esc(whoName)}</strong>
          <span>${esc(prettyRecordTime(record.createdAt))}</span>
        </div>
      </div>`
    : `<span class="record-time">${icon('i-clock')}${esc(prettyRecordTime(record.createdAt))}</span>`;

  return `<article class="record-item" role="button" tabindex="0" data-action="edit-record" data-id="${esc(record.id)}" aria-label="编辑 ${esc(whoName)} 的这条记录">
    <div class="record-top">
      ${top}
      <span class="record-edit">${icon('i-edit')}编辑</span>
    </div>
    <div class="record-tags">${record.tags.map(renderTagPill).join('')}</div>
    ${record.note?.trim() ? `<p class="record-note">${esc(record.note.trim())}</p>` : ''}
  </article>`;
}

function renderMiniEmpty() {
  return `<div class="mini-empty">
    <span class="mini-empty__icon">${icon('i-note')}</span>
    <strong>还没有记录</strong>
    <p>从上面的词条里轻点一个，记下孩子的第一个闪光点吧。</p>
  </div>`;
}

function renderStudentNotFound() {
  return `${renderTopbar()}
    <main class="page">
      <div class="empty-state" style="margin-top: 24px">
        <span class="empty-state__icon">${icon('i-users')}</span>
        <h1 class="empty-state__title">没有找到这位学生</h1>
        <p class="empty-state__text">可能已经被删除，或名单里已经没有这个名字了。</p>
        <div class="empty-state__actions"><a class="primary-btn" href="#/home">返回首页</a></div>
      </div>
    </main>`;
}

function renderStudent(id) {
  const student = getStudentById(id);
  if (!student) return renderStudentNotFound();

  const records = getStudentRecords(state.records, id);
  const stats = getStudentStats(state.records, id, catalog);
  const includeNotes = Boolean(state.settings.includeNotesInComment);
  const hasNote = records.some((record) => record.note.trim());
  const effectiveConfig = getEffectiveCommentConfig(id);
  const commentState = getCurrentComment(student, records);
  const isEditing = ui.commentEditing?.studentId === id;
  const editingDraft = isEditing ? ui.commentEditing.draft : '';
  const wordCount = countCommentChars(isEditing ? editingDraft : commentState.text);
  const statusClass = isEditing ? ' is-editing' : commentState.isManual ? ' is-manual' : '';
  const statusLabel = isEditing ? '编辑中' : commentState.isManual ? '已手动修改' : '自动同步';
  const defaultCategory = stats.positiveOccurrenceCount === 0 && stats.attentionCount > 0 ? ATTENTION_CATEGORY : 'learning';
  const activeCat = CATEGORY_MAP.has(ui.detailCategory[id]) ? ui.detailCategory[id] : defaultCategory;
  const group = catalog.groupById.get(activeCat) || CATEGORY_MAP.get(activeCat);

  const categoryTabs = TAG_GROUPS.map(
    (item) => `<button type="button" class="cat-tab${item.id === activeCat ? ' is-active' : ''}" aria-pressed="${item.id === activeCat}" data-action="detail-category" data-id="${esc(id)}" data-cat="${item.id}">
      <span class="cat-dot"></span>${item.name}
    </button>`,
  ).join('');

  const quickTagDefs = group.tags.filter((tag) => !tag.hidden);
  const quickTags = quickTagDefs.length
    ? quickTagDefs
    .map(
      (tag) => `<button type="button" class="tag-chip" data-action="quick-tag" data-id="${esc(id)}" data-key="${esc(tag.key)}">
        <span class="chip-dot"></span><span>${esc(tag.label)}</span>
      </button>`,
    )
        .join('')
    : `<div class="tag-empty">${icon('i-tag')}<span>这个分类暂时没有可用的词条。</span><a class="text-btn" href="#/library">去词库添加或恢复</a></div>`;

  const noteHint = includeNotes
    ? hasNote
      ? '已开启：备注会作为事例写入'
      : '已开启备注写入，暂无备注'
    : '备注暂不写入评语';

  let commentFoot;
  if (isEditing) {
    const emptyDraft = !editingDraft.trim();
    commentFoot = `<div class="comment-foot comment-foot--editing">
      <span class="comment-hint">正在手动编辑，保存后标注「已手动修改」。</span>
      <div class="comment-actions">
        <button type="button" class="mini-btn" data-action="cancel-comment-edit">取消</button>
        <button type="button" class="mini-btn primary" id="commentSaveEdit" data-action="save-comment-edit" ${emptyDraft ? 'disabled' : ''}>${icon('i-check')}保存修改</button>
      </div>
    </div>`;
  } else if (commentState.isManual) {
    commentFoot = `<div class="comment-foot">
      <span class="comment-hint">自动生成已暂停</span>
      <div class="comment-actions">
        <button type="button" class="mini-btn" data-action="restore-auto-comment" data-id="${esc(id)}">${icon('i-refresh')}恢复自动</button>
        <button type="button" class="mini-btn" data-action="edit-comment" data-id="${esc(id)}">${icon('i-edit')}编辑</button>
        <button type="button" class="mini-btn primary" data-action="copy-comment" data-id="${esc(id)}">${icon('i-copy')}复制</button>
      </div>
    </div>`;
  } else {
    commentFoot = `<div class="comment-foot">
      <span class="comment-hint">${noteHint}</span>
      <div class="comment-actions">
        <button type="button" class="mini-btn" data-action="alternate-comment" data-id="${esc(id)}">${icon('i-refresh')}换个写法</button>
        <button type="button" class="mini-btn" data-action="edit-comment" data-id="${esc(id)}">${icon('i-edit')}编辑</button>
        <button type="button" class="mini-btn primary" data-action="copy-comment" data-id="${esc(id)}">${icon('i-copy')}复制</button>
      </div>
    </div>`;
  }

  return `<header class="detail-topbar">
      <button type="button" class="icon-btn ghost" data-action="go-home" aria-label="返回首页">${icon('i-chevron-left')}</button>
      <span class="topbar-title">学生档案</span>
      <div class="detail-actions">
        ${themeToggleButtonHTML()}
        <button type="button" class="icon-btn ghost" data-action="edit-student" data-id="${esc(id)}" aria-label="编辑学生信息">${icon('i-edit')}</button>
      </div>
    </header>
    <main class="page detail-page">
      <section class="student-hero">
        <div class="hero-avatar-wrap">
          ${avatarHTML(student.name, student.id, 76)}
          <span class="hero-spark">${icon('i-sparkles')}</span>
        </div>
        <div class="student-hero-copy">
          <h1>${esc(student.name)}</h1>
          <p>${student.studentNo ? `学号 ${esc(student.studentNo)} · ` : ''}${esc(state.classInfo.name)}</p>
        </div>
      </section>

      <div class="stat-strip">
        <div class="stat"><strong>${stats.recordCount}</strong><span>成长记录</span></div>
        <div class="stat"><strong>${stats.positiveTagCount}</strong><span>闪光词</span></div>
        <div class="stat${stats.attentionCount > 0 ? ' is-warn' : ''}"><strong>${stats.attentionCount}</strong><span>需要留意</span></div>
      </div>

      <section class="comment-card" aria-labelledby="commentHeading">
        <div class="comment-head">
          <div class="comment-title">${icon('i-sparkles')}<h2 id="commentHeading">评语预览</h2></div>
          <div class="comment-head-meta">
            <span class="comment-count" id="commentCount" title="字数不含空格与换行">共 ${wordCount} 字</span>
            <span class="sync-pill${statusClass}" id="commentStatus">${statusLabel}</span>
          </div>
        </div>
        ${renderStyleControls({
          options: effectiveConfig,
          actionPrefix: 'comment-style',
          studentId: id,
          disabled: isEditing,
        })}
        ${
          isEditing
            ? `<textarea id="commentEditor" class="comment-editor" maxlength="${MANUAL_COMMENT_MAX_LENGTH}" aria-label="编辑评语" spellcheck="false">${esc(editingDraft)}</textarea>`
            : `<p class="comment-text${commentState.isManual ? ' is-manual' : ''}" data-comment>${esc(commentState.text)}</p>`
        }
        ${commentFoot}
      </section>

      <section class="panel quick-panel" aria-labelledby="quickHeading">
        <div class="section-head compact">
          <div><h2 id="quickHeading">点词记录</h2><p>轻点词条，马上记下</p></div>
          <button type="button" class="mini-btn subtle" data-action="open-full-record" data-id="${esc(id)}">${icon('i-note')}详细记录</button>
        </div>
        <div class="category-tabs" role="group" aria-label="选择表现分类">${categoryTabs}</div>
        <div class="tag-cloud" data-cat="${activeCat}">${quickTags}</div>
        <p class="hint-line">${icon('i-info')}<span>点一下就记上；想补充文字，记录后点「添加备注」。</span></p>
      </section>

      <section class="detail-history" aria-labelledby="detailHistoryHeading">
        <div class="section-head">
          <div>
            <h2 id="detailHistoryHeading">记录历史</h2>
            <p>${records.length ? `${records.length} 条 · 点按任意一条可查看或编辑` : '还没有记录'}</p>
          </div>
        </div>
        ${
          records.length
            ? `<div class="record-list">${records.map((record) => renderRecordItem(record)).join('')}</div>`
            : renderMiniEmpty()
        }
      </section>
    </main>`;
}

/* -------------------------------------------------------------------------- */
/*                                  记录历史                                  */
/* -------------------------------------------------------------------------- */

function historyFilterChips() {
  const options = [{ id: 'all', name: '全部' }, ...TAG_GROUPS.map((group) => ({ id: group.id, name: group.name }))];
  return options
    .map(
      (option) =>
        `<button type="button" class="filter-chip${ui.history.category === option.id ? ' is-active' : ''}" data-action="history-category" data-cat="${option.id}" aria-pressed="${ui.history.category === option.id}">${option.name}</button>`,
    )
    .join('');
}

function filteredHistoryRecords() {
  const keyword = ui.history.query.trim().toLowerCase();
  const category = ui.history.category;
  return sortRecordsNewestFirst(state.records).filter((record) => {
    if (category !== 'all' && !record.tags.some((tag) => tag.category === category)) return false;
    if (!keyword) return true;
    const student = getStudentById(record.studentId);
    const haystack = [
      student?.name || '',
      student?.studentNo || '',
      record.note || '',
      ...record.tags.map((tag) => tag.label),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(keyword);
  });
}

function renderHistoryFeed() {
  const records = filteredHistoryRecords();
  const filtered = Boolean(ui.history.query.trim()) || ui.history.category !== 'all';

  if (!records.length) {
    return `<div class="empty-state empty-state--search">
      <span class="empty-state__icon">${icon('i-search')}</span>
      <h3 class="empty-state__title">没有找到匹配的记录</h3>
      <p class="empty-state__text">换个关键词或分类试试，也可以清除筛选查看全部记录。</p>
      <div class="empty-state__actions"><button type="button" class="ghost-btn" data-action="clear-history-filters">清除筛选</button></div>
    </div>`;
  }

  const groups = new Map();
  for (const record of records) {
    const key = dateKey(record.createdAt);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }

  const blocks = [...groups.values()]
    .map(
      (group) => `<section class="history-group">
        <h3 class="history-day">${esc(formatDayLabel(group[0].createdAt))}</h3>
        <div class="record-list">${group.map((record) => renderRecordItem(record, { showStudent: true })).join('')}</div>
      </section>`,
    )
    .join('');

  return `<div class="feed-count">${filtered ? `找到 ${records.length} 条记录` : `共 ${records.length} 条记录`}</div>${blocks}`;
}

function refreshHistoryFeed() {
  const feed = document.getElementById('historyFeed');
  if (feed) feed.innerHTML = renderHistoryFeed();
  const clear = document.getElementById('historyClear');
  if (clear) clear.hidden = !ui.history.query;
}

function renderHistory() {
  const title = `<section class="page-title">
    <p class="overline">回看每一个瞬间</p>
    <h1>记录历史</h1>
    <p class="subtitle">所有记录都在这里。点按任意一条，可以随时查看、编辑或删除。</p>
  </section>`;

  if (!state.records.length) {
    return `${renderTopbar()}
      <main class="page history-page">
        ${title}
        <div class="empty-state">
          <span class="empty-state__icon">${icon('i-history')}</span>
          <h2 class="empty-state__title">还没有成长记录</h2>
          <p class="empty-state__text">去首页点开一个孩子，点选词条，就能记下第一条表现。评语也会跟着一起更新。</p>
          <div class="empty-state__actions"><a class="primary-btn" href="#/home">去记录第一条</a></div>
        </div>
      </main>
      ${renderTabbar('history')}`;
  }

  return `${renderTopbar()}
    <main class="page history-page">
      ${title}
      <div class="history-tools">
        <div class="search-box">
          ${icon('i-search')}
          <input id="historySearch" type="search" value="${esc(ui.history.query)}" placeholder="搜索学生、词条或备注" aria-label="搜索记录" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" />
          <button type="button" id="historyClear" class="search-clear" data-action="clear-history-search" aria-label="清除搜索" ${ui.history.query ? '' : 'hidden'}>${icon('i-close')}</button>
        </div>
        <div class="filter-row" role="group" aria-label="按表现分类筛选">${historyFilterChips()}</div>
      </div>
      <div id="historyFeed">${renderHistoryFeed()}</div>
    </main>
    ${renderTabbar('history')}`;
}

/* -------------------------------------------------------------------------- */
/*                                  批量记录                                  */
/* -------------------------------------------------------------------------- */

function getBatchPreset(presetId) {
  return BATCH_PRESETS.find((preset) => preset.id === presetId) || null;
}

function renderBatch() {
  const title = `<section class="page-title">
    <p class="overline">一起记录</p>
    <h1>批量记录</h1>
    <p class="subtitle">早读、卫生、运动会……一次选词，写给所有孩子。</p>
  </section>`;

  if (!state.students.length) {
    return `${renderTopbar()}
      <main class="page batch-page">
        ${title}
        <div class="empty-state">
          <span class="empty-state__icon">${icon('i-batch')}</span>
          <h2 class="empty-state__title">先导入班级名单</h2>
          <p class="empty-state__text">有了学生名单，就可以一次选择多位同学，把早读、卫生、运动会这些集体表现一起记下来。</p>
          <div class="empty-state__actions"><button type="button" class="primary-btn" data-action="open-import">${icon('i-plus')}导入班级名单</button></div>
        </div>
      </main>
      ${renderTabbar('batch')}`;
  }

  const validIds = new Set(state.students.map((student) => student.id));
  ui.batch.selected = [...new Set(ui.batch.selected)].filter((id) => validIds.has(id));
  ui.batch.tags = [...new Set(ui.batch.tags)].filter((key) => catalog.visibleTagKeys.has(key));
  if (!CATEGORY_MAP.has(ui.batch.category)) ui.batch.category = 'learning';

  const selected = new Set(ui.batch.selected);
  const chosenTags = new Set(ui.batch.tags);
  const activeCategory = ui.batch.category;
  const activeGroup = catalog.groupById.get(activeCategory) || CATEGORY_MAP.get(activeCategory);
  const includeNotes = Boolean(state.settings.includeNotesInComment);
  const ready = selected.size > 0 && chosenTags.size > 0;

  const pickerButtons = [...state.students]
    .sort((a, b) => a.order - b.order)
    .map((student) => {
      const isSelected = selected.has(student.id);
      return `<button type="button" class="pick-student${isSelected ? ' is-selected' : ''}" role="checkbox" aria-checked="${isSelected}" data-action="batch-toggle" data-id="${esc(student.id)}">
        <span class="pick-check">${isSelected ? icon('i-check') : ''}</span>
        <span class="pick-name">${esc(student.name)}</span>
        ${student.studentNo ? `<span class="pick-no">${esc(student.studentNo)}</span>` : ''}
      </button>`;
    })
    .join('');

  const visiblePresets = BATCH_PRESETS.filter((preset) =>
    preset.tags.every((key) => catalog.visibleTagKeys.has(key)),
  );
  const presets = visiblePresets
    .map((preset) => {
      const active = preset.tags.every((key) => chosenTags.has(key));
      return `<button type="button" class="preset-chip${active ? ' is-active' : ''}" data-action="batch-preset" data-preset="${preset.id}" aria-pressed="${active}">${preset.label}</button>`;
    })
    .join('');

  const categoryTabs = TAG_GROUPS.map(
    (group) => `<button type="button" class="cat-tab${group.id === activeCategory ? ' is-active' : ''}" aria-pressed="${group.id === activeCategory}" data-action="batch-cat" data-cat="${group.id}">
      <span class="cat-dot"></span>${group.name}
    </button>`,
  ).join('');

  const visibleTagDefs = activeGroup.tags.filter((tag) => !tag.hidden);
  const tagButtons = visibleTagDefs.length
    ? visibleTagDefs
        .map((tag) => {
          const isSelected = chosenTags.has(tag.key);
          return `<button type="button" class="tag-chip${isSelected ? ' is-selected' : ''}" role="checkbox" aria-checked="${isSelected}" data-action="batch-tag" data-key="${esc(tag.key)}">
            <span class="chip-dot"></span><span>${esc(tag.label)}</span><span class="chip-check">${isSelected ? icon('i-check') : ''}</span>
          </button>`;
        })
        .join('')
    : `<div class="tag-empty">${icon('i-tag')}<span>这个分类暂时没有可用的词条，去「词库」添加或恢复吧。</span></div>`;

  const noteLength = ui.batch.note.length;

  return `${renderTopbar()}
    <main class="page batch-page">
      ${title}

      <section class="panel" aria-labelledby="batchStudentsHeading">
        <div class="section-head compact">
          <div><h2 id="batchStudentsHeading">选择学生</h2><p>已选 ${selected.size} 人</p></div>
          <div class="pick-actions">
            <button type="button" class="text-btn" data-action="batch-select-all">全选</button>
            <button type="button" class="text-btn" data-action="batch-clear">清空</button>
          </div>
        </div>
        <div class="student-picker" role="group" aria-label="选择要记录的学生">${pickerButtons}</div>
      </section>

      <section class="panel" aria-labelledby="batchTagsHeading">
        <div class="section-head compact">
          <div><h2 id="batchTagsHeading">选择表现词</h2><p>可跨分类选择，已选 ${chosenTags.size} 个</p></div>
          ${chosenTags.size ? `<button type="button" class="text-btn" data-action="batch-clear-tags">清空词条</button>` : ''}
        </div>
        ${presets ? `<div class="preset-row"><span class="preset-label">快捷场景</span>${presets}</div>` : ''}
        <div class="category-tabs" role="group" aria-label="选择表现分类">${categoryTabs}</div>
        <div class="tag-cloud" data-cat="${activeCategory}">${tagButtons}</div>
        <p class="hint-line">${icon('i-info')}<span>点选词条后，会同时记到上面勾选的所有学生名下。</span></p>
      </section>

      <section class="panel" aria-labelledby="batchNoteHeading">
        <div class="section-head compact">
          <div><h2 id="batchNoteHeading">写一句备注</h2><p>选填 · 最多 ${NOTE_MAX_LENGTH} 字</p></div>
        </div>
        <textarea id="batchNote" class="field-textarea" maxlength="${NOTE_MAX_LENGTH}" placeholder="例如：早读时声音响亮，坐姿端正。" aria-label="批量记录备注">${esc(ui.batch.note)}</textarea>
        <div class="char-meta">
          <span>${includeNotes ? '已开启：备注会作为事例写入评语' : '备注默认不计入评语，可在设置中开启'}</span>
          <span id="batchNoteCount">${noteLength}/${NOTE_MAX_LENGTH}</span>
        </div>
      </section>

      <div class="batch-submit-card">
        <div class="batch-summary">
          <strong>${selected.size} 位同学 · ${chosenTags.size} 个表现词</strong>
          <span>${ready ? '保存后，每位同学的评语都会自动更新' : '请先选择学生和表现词'}</span>
        </div>
        <button type="button" class="primary-btn" data-action="batch-save" ${ready ? '' : 'disabled'}>${icon('i-check')}保存批量记录</button>
      </div>
    </main>
    ${renderTabbar('batch')}`;
}

/* -------------------------------------------------------------------------- */
/*                                   设置                                     */
/* -------------------------------------------------------------------------- */

function renderSettings() {
  const notesOn = Boolean(state.settings.includeNotesInComment);
  return `${renderTopbar()}
    <main class="page settings-page">
      <section class="page-title">
        <p class="overline">让评语更像你</p>
        <h1>设置</h1>
        <p class="subtitle">所有数据只保存在这台设备上，不会上传到任何服务器。</p>
      </section>

      <section class="settings-group">
        <h2 class="group-label">班级信息</h2>
        <div class="settings-card">
          <label class="field-label" for="classNameInput">班级名称</label>
          <input id="classNameInput" class="text-input" type="text" maxlength="24" value="${esc(state.classInfo.name)}" placeholder="例如：三年级（2）班" autocomplete="off" enterkeyhint="done" />
          <div class="field-meta">${state.students.length} 名学生 · ${state.records.length} 条记录${state.isDemo ? ' · 当前为示例班级' : ''}</div>
        </div>
      </section>

      <section class="settings-group">
        <h2 class="group-label">外观</h2>
        <div class="settings-card">
          <div class="setting-row">
            <div class="setting-copy">
              <strong>黑夜模式</strong>
              <p>深色界面，夜间查看更柔和；也可以点页面顶部的月亮 / 太阳按钮一键切换。</p>
            </div>
            <button type="button" class="switch${isDarkTheme() ? ' is-on' : ''}" role="switch" aria-checked="${isDarkTheme()}" aria-label="切换黑夜模式" data-action="toggle-theme"><span></span></button>
          </div>
        </div>
      </section>

      <section class="settings-group">
        <h2 class="group-label">评语偏好</h2>
        <div class="settings-card">
          <div class="setting-row">
            <div class="setting-copy">
              <strong>把备注写进评语</strong>
              <p>开启后，备注会以事例的方式写入评语，并根据篇幅选取最近的 1–3 条；默认不写入。</p>
            </div>
            <button type="button" class="switch${notesOn ? ' is-on' : ''}" role="switch" aria-checked="${notesOn}" aria-label="把备注写进评语" data-action="toggle-notes"><span></span></button>
          </div>
          <div class="default-style-block">
            <div class="default-style-head">
              <strong>默认评语样式</strong>
              <p>未单独指定语气、篇幅或称呼的学生会跟随这里的默认值；逐人设置优先。</p>
            </div>
            ${renderStyleControls({
              options: getDefaultCommentOptions(),
              actionPrefix: 'default-style',
            })}
          </div>
        </div>
      </section>

      <section class="settings-group">
        <h2 class="group-label">词库与全班评语</h2>
        <div class="settings-card action-list">
          <a class="action-row" href="#/library">
            <span class="action-icon">${icon('i-tag')}</span>
            <span class="action-copy"><strong>词库管理</strong><small>添加、改名或删除自定义词，隐藏 / 恢复自带词</small></span>
            ${icon('i-chevron-right', 'action-chevron')}
          </a>
          <button type="button" class="action-row" data-action="open-class-export">
            <span class="action-icon">${icon('i-download')}</span>
            <span class="action-copy"><strong>导出全班评语</strong><small>一键复制，或下载 TXT / CSV</small></span>
            ${icon('i-chevron-right', 'action-chevron')}
          </button>
        </div>
      </section>

      <section class="settings-group">
        <h2 class="group-label">数据与备份</h2>
        <div class="settings-card action-list">
          <button type="button" class="action-row" data-action="export-data">
            <span class="action-icon">${icon('i-download')}</span>
            <span class="action-copy"><strong>导出数据备份</strong><small>学生、记录和设置，保存为 JSON 文件</small></span>
            ${icon('i-chevron-right', 'action-chevron')}
          </button>
          <button type="button" class="action-row" data-action="import-backup">
            <span class="action-icon">${icon('i-upload')}</span>
            <span class="action-copy"><strong>导入备份</strong><small>从之前的备份文件恢复班级数据</small></span>
            ${icon('i-chevron-right', 'action-chevron')}
          </button>
          <button type="button" class="action-row" data-action="restore-demo">
            <span class="action-icon">${icon('i-refresh')}</span>
            <span class="action-copy"><strong>恢复示例班级</strong><small>重置为最初的示例名单和记录</small></span>
            ${icon('i-chevron-right', 'action-chevron')}
          </button>
          <button type="button" class="action-row danger" data-action="clear-all">
            <span class="action-icon">${icon('i-trash')}</span>
            <span class="action-copy"><strong>清空全部数据</strong><small>删除所有学生、记录和设置</small></span>
            ${icon('i-chevron-right', 'action-chevron')}
          </button>
        </div>
      </section>

      <section class="install-card" aria-labelledby="installHeading">
        <div class="install-head">
          <span class="install-icon">${icon('i-share')}</span>
          <div><h2 id="installHeading">安装到 iPhone</h2><p>先安装，再从桌面的「小满评语」开始记录。</p></div>
        </div>
        <ol class="steps">
          <li><span>1</span><p>用 <strong>Safari</strong> 打开本应用（需 HTTPS）。</p></li>
          <li><span>2</span><p>点底部 <strong>分享</strong> 按钮，选择「添加到主屏幕」。</p></li>
          <li><span>3</span><p>点「添加」后，从桌面的「小满评语」进入使用。</p></li>
        </ol>
        <p class="install-note">${icon('i-info')}<span>离线功能需通过 HTTPS。Safari 与主屏幕 App 的数据互不相通，建议先安装再记录；已经录入的数据可通过「导出备份 / 导入备份」迁移。</span></p>
      </section>

      <footer class="settings-footer">
        <span class="footer-logo"><svg class="icon icon--logo" viewBox="0 0 32 32" aria-hidden="true"><use href="#i-message-heart"></use></svg></span>
        <p>小满评语 · v1.2.0</p>
        <small>看见每个孩子的闪光点</small>
      </footer>
    </main>
    ${renderTabbar('settings')}`;
}

/* -------------------------------------------------------------------------- */
/*                                  词库管理                                  */
/* -------------------------------------------------------------------------- */

function countCustomTagUsage(tag) {
  return state.records.filter((record) =>
    record.tags.some((item) => item.category === tag.category && item.label === tag.label),
  ).length;
}

function renderCustomTagItem(tag) {
  const group = CATEGORY_MAP.get(tag.category);
  const isAttention = tag.category === ATTENTION_CATEGORY;
  const wordingLabel = isAttention ? '评语说法' : '评语写法';
  const wording = isAttention
    ? tag.customAdvice || '未填写，评语中会使用通用建议'
    : tag.phrase || tag.label;
  const usage = countCustomTagUsage(tag);
  return `<article class="custom-tag-card" data-cat="${esc(tag.category)}">
    <div class="custom-tag-main">
      <div class="custom-tag-title">
        <span class="tag-cat-badge"><span class="cat-dot"></span>${esc(group?.name || '其他')}</span>
        <h3>${esc(tag.label)}</h3>
        ${usage ? `<span class="usage-pill">${usage} 条记录</span>` : ''}
      </div>
      <p class="custom-tag-wording"><span>${wordingLabel}</span>${esc(wording)}</p>
    </div>
    <div class="custom-tag-actions">
      <button type="button" class="icon-btn small" data-action="edit-custom-tag" data-id="${esc(tag.id)}" aria-label="编辑 ${esc(tag.label)}">${icon('i-edit')}</button>
      <button type="button" class="icon-btn small danger-soft" data-action="delete-custom-tag" data-id="${esc(tag.id)}" aria-label="删除 ${esc(tag.label)}">${icon('i-trash')}</button>
    </div>
  </article>`;
}

function renderBuiltinGroupCard(group) {
  const builtin = group.tags.filter((tag) => tag.builtin);
  const hidden = builtin.filter((tag) => tag.hidden).length;
  return `<section class="lib-group" data-cat="${esc(group.id)}">
    <div class="lib-group-head">
      <div class="lib-group-title">${icon(group.icon)}<span>${esc(group.name)}</span></div>
      <span class="lib-group-meta">${builtin.length - hidden}/${builtin.length} 可用</span>
    </div>
    <div class="lib-tag-cloud">
      ${builtin
        .map(
          (tag) => `<span class="lib-tag${tag.hidden ? ' is-hidden' : ''}">
            <span class="lib-tag-name">${esc(tag.label)}</span>
            <button type="button" class="lib-toggle" data-action="toggle-builtin-tag" data-key="${esc(tag.key)}" aria-label="${tag.hidden ? '恢复' : '隐藏'}自带词 ${esc(tag.label)}">${tag.hidden ? '恢复' : '隐藏'}</button>
          </span>`,
        )
        .join('')}
    </div>
  </section>`;
}

function renderLibrary() {
  const customTags = state.tagLibrary.customTags;
  const builtinGroups = TAG_GROUPS.map((group) => catalog.groupById.get(group.id)).filter(Boolean);
  const builtinTotal = builtinGroups.reduce((total, group) => total + group.tags.filter((tag) => tag.builtin).length, 0);
  const hiddenCount = builtinGroups.reduce(
    (total, group) => total + group.tags.filter((tag) => tag.builtin && tag.hidden).length,
    0,
  );
  const visibleCount = builtinTotal - hiddenCount + customTags.length;

  return `${renderTopbar()}
    <main class="page library-page">
      <section class="page-title">
        <p class="overline">让词库更懂你的班级</p>
        <h1>词库管理</h1>
        <p class="subtitle">自带词可以隐藏，随时恢复；自定义词可以添加、改名或删除。改名会同步更新历史记录里的旧词。</p>
      </section>

      <div class="library-summary">
        <div class="library-stat"><strong>${visibleCount}</strong><span>个可用词条</span></div>
        <div class="library-stat"><strong>${hiddenCount}</strong><span>个自带词已隐藏</span></div>
        <div class="library-stat"><strong>${customTags.length}</strong><span>个自定义词</span></div>
      </div>

      <button type="button" class="primary-btn library-add-btn" data-action="open-add-tag">${icon('i-plus')}添加自定义词</button>

      <section class="library-section" aria-labelledby="customTagsHeading">
        <div class="section-head">
          <div><h2 id="customTagsHeading">自定义词</h2><p>改名会同步更新历史记录与自动评语</p></div>
        </div>
        ${
          customTags.length
            ? `<div class="custom-tag-list">${customTags.map(renderCustomTagItem).join('')}</div>`
            : `<div class="mini-empty library-custom-empty">
                <span class="mini-empty__icon">${icon('i-tag')}</span>
                <strong>还没有自定义词</strong>
                <p>点上方「添加自定义词」，把班级里常说的话、常关注的表现加进词库。</p>
              </div>`
        }
      </section>

      <section class="library-section" aria-labelledby="builtinTagsHeading">
        <div class="section-head">
          <div><h2 id="builtinTagsHeading">自带词</h2><p>隐藏后不再出现在选词面板，已有记录与自动评语不受影响</p></div>
        </div>
        <div class="lib-group-list">${builtinGroups.map(renderBuiltinGroupCard).join('')}</div>
      </section>
    </main>
    ${renderTabbar('library')}`;
}

function readTagEditorFields() {
  if (sheetCtx?.type !== 'tag-editor') return;
  const labelEl = document.getElementById('tagLabelInput');
  const phraseEl = document.getElementById('tagPhraseInput');
  const adviceEl = document.getElementById('tagAdviceInput');
  const select = document.getElementById('tagCategorySelect');
  if (labelEl) sheetCtx.label = labelEl.value;
  if (phraseEl) sheetCtx.phrase = phraseEl.value;
  if (adviceEl) sheetCtx.customAdvice = adviceEl.value;
  if (select) sheetCtx.category = select.value;
}

function tagEditorSheetHTML(ctx) {
  const isEdit = ctx.mode === 'edit';
  const isAttention = ctx.category === ATTENTION_CATEGORY;
  const group = CATEGORY_MAP.get(ctx.category);
  const categoryField = isEdit
    ? `<div class="readonly-field" data-cat="${esc(ctx.category)}"><span class="cat-dot"></span>${esc(group?.name || '未分类')}</div>`
    : `<select id="tagCategorySelect" class="text-input select-input" aria-label="词条分类">
        ${TAG_GROUPS.map(
          (item) => `<option value="${item.id}" ${item.id === ctx.category ? 'selected' : ''}>${esc(item.name)}</option>`,
        ).join('')}
      </select>`;

  return `${sheetHeaderHTML(isEdit ? '编辑自定义词' : '添加自定义词', isEdit ? '改名会同步更新所有历史记录中的旧词' : '为你的班级补充更贴切的词条')}
    <div class="sheet-body">
      <div class="form-field">
        <label class="field-label" for="${isEdit ? 'tagCategoryReadonly' : 'tagCategorySelect'}">分类</label>
        ${isEdit ? categoryField.replace('<div class="readonly-field"', '<div id="tagCategoryReadonly" class="readonly-field"') : categoryField}
      </div>
      <div class="form-field">
        <label class="field-label" for="tagLabelInput">词条名称</label>
        <input id="tagLabelInput" class="text-input" type="text" maxlength="${TAG_LABEL_MAX_LENGTH}" value="${esc(ctx.label)}" placeholder="${isAttention ? '例如：经常忘带作业' : '例如：爱动脑筋'}" autocomplete="off" enterkeyhint="done" autofocus />
        <p class="field-meta">同一分类下不能与已有词条重名。</p>
      </div>
      ${
        isAttention
          ? `<div class="form-field">
              <label class="field-label" for="tagAdviceInput">评语说法（选填）</label>
              <textarea id="tagAdviceInput" class="field-textarea" maxlength="${TAG_ADVICE_MAX_LENGTH}" placeholder="例如：经常忘带作业的时候，试着前一晚照着课表整理书包。">${esc(ctx.customAdvice || '')}</textarea>
              <p class="field-meta">写一句会出现在评语提醒中的话，建议同时点明具体问题和做法；不填时使用通用建议。</p>
            </div>`
          : `<div class="form-field">
              <label class="field-label" for="tagPhraseInput">评语写法（选填）</label>
              <input id="tagPhraseInput" class="text-input" type="text" maxlength="${TAG_PHRASE_MAX_LENGTH}" value="${esc(ctx.phrase || '')}" placeholder="例如：爱动脑筋、善于思考" autocomplete="off" />
              <p class="field-meta">会直接写进评语里的说法；不填时直接使用词条名称。</p>
            </div>`
      }
      <p id="tagFormError" class="field-error" hidden></p>
      ${
        isEdit
          ? `<p class="sheet-note">改名会同步替换历史记录中的旧词；手动修改过的评语不会自动改写，恢复自动后生效。</p>`
          : ''
      }
    </div>
    <div class="sheet-footer">
      <button type="button" class="ghost-btn" data-action="close-sheet">取消</button>
      <button type="button" class="primary-btn" data-action="save-custom-tag">${icon('i-check')}${isEdit ? '保存修改' : '添加词条'}</button>
    </div>`;
}

function paintTagEditorSheet({ keepScroll = false } = {}) {
  if (sheetCtx?.type !== 'tag-editor') return;
  paintSheet(tagEditorSheetHTML(sheetCtx), { keepScroll });
}

function openTagEditorSheet({ tagId = null } = {}) {
  const tag = tagId ? state.tagLibrary.customTags.find((item) => item.id === tagId) : null;
  if (tagId && !tag) return;
  sheetCtx = tag
    ? {
        type: 'tag-editor',
        mode: 'edit',
        tagId: tag.id,
        category: tag.category,
        label: tag.label,
        phrase: tag.phrase || '',
        customAdvice: tag.customAdvice || '',
      }
    : {
        type: 'tag-editor',
        mode: 'create',
        tagId: null,
        category: 'learning',
        label: '',
        phrase: '',
        customAdvice: '',
      };
  paintTagEditorSheet();
}

function saveCustomTagFromSheet() {
  if (sheetCtx?.type !== 'tag-editor') return;
  readTagEditorFields();
  const ctx = sheetCtx;
  const category = CATEGORY_MAP.has(ctx.category) ? ctx.category : 'learning';
  const label = cleanTagText(ctx.label, TAG_LABEL_MAX_LENGTH);
  const errorEl = document.getElementById('tagFormError');
  const nameInput = document.getElementById('tagLabelInput');
  const fail = (message) => {
    if (errorEl) {
      errorEl.hidden = false;
      errorEl.textContent = message;
    }
    nameInput?.focus();
  };
  if (!label) {
    fail('请填写词条名称。');
    return;
  }

  const selfId = ctx.mode === 'edit' ? ctx.tagId : null;
  const existing = catalog.labelIndex.get(`${category}::${label.toLocaleLowerCase()}`);
  if (existing && !existing.archived && (existing.builtin || existing.id !== selfId)) {
    fail(`「${label}」已经存在于这个分类中，请换一个名称。`);
    return;
  }

  const isAttention = category === ATTENTION_CATEGORY;
  const phrase = isAttention ? label : cleanTagText(ctx.phrase, TAG_PHRASE_MAX_LENGTH) || label;
  const customAdvice = isAttention ? cleanTagText(ctx.customAdvice, TAG_ADVICE_MAX_LENGTH) : '';

  if (ctx.mode === 'edit') {
    const target = state.tagLibrary.customTags.find((item) => item.id === ctx.tagId);
    if (!target) {
      closeSheet();
      return;
    }
    const oldCategory = target.category;
    const oldLabel = target.label;
    const labelChanged = oldCategory !== category || oldLabel !== label;
    target.category = category;
    target.label = label;
    target.phrase = phrase;
    target.customAdvice = customAdvice;
    if (labelChanged) {
      for (const record of state.records) {
        for (const tag of record.tags) {
          if (tag.category === oldCategory && tag.label === oldLabel) {
            tag.category = category;
            tag.label = label;
          }
        }
      }
    }
    saveState();
    rebuildCatalog();
    closeSheet();
    render({ keepScroll: true });
    showToast(labelChanged ? `已保存，历史记录已同步为「${label}」` : '自定义词已更新');
    return;
  }

  state.tagLibrary.customTags.push({
    id: newId('ct'),
    category,
    label,
    phrase,
    customAdvice,
    createdAt: new Date().toISOString(),
  });
  saveState();
  rebuildCatalog();
  closeSheet();
  render({ keepScroll: true });
  showToast(`已添加自定义词「${label}」`);
}

function askDeleteCustomTag(tagId) {
  const tag = state.tagLibrary.customTags.find((item) => item.id === tagId);
  if (!tag) return;
  openConfirm({
    title: '删除自定义词？',
    message: `「${tag.label}」将从词库和选词面板中移除。已有记录里的这个词及其评语写法会保留；手动修改过的评语不会被改写。`,
    confirmLabel: '删除词条',
    danger: true,
    onConfirm: () => {
      const index = state.tagLibrary.customTags.findIndex((item) => item.id === tagId);
      if (index >= 0) {
        const [removed] = state.tagLibrary.customTags.splice(index, 1);
        state.tagLibrary.archivedCustomTags.push({ ...removed, archivedAt: new Date().toISOString() });
      }
      saveState();
      rebuildCatalog();
      closeSheet();
      render({ keepScroll: true });
      showToast(`已删除自定义词「${tag.label}」，历史记录仍保留`);
    },
  });
}

function toggleBuiltinTag(key) {
  const tag = catalog.tagIndex.get(key);
  if (!tag || !tag.builtin) return;
  const hidden = new Set(state.tagLibrary.hiddenBuiltinKeys || []);
  const willHide = !hidden.has(key);
  if (willHide) hidden.add(key);
  else hidden.delete(key);
  state.tagLibrary.hiddenBuiltinKeys = [...hidden];
  saveState();
  rebuildCatalog();
  render({ keepScroll: true });
  showToast(
    willHide
      ? `已隐藏「${tag.label}」，可在自带词中随时恢复`
      : `已恢复「${tag.label}」，重新出现在选词面板`,
  );
}

/* -------------------------------------------------------------------------- */
/*                                 全班评语导出                               */
/* -------------------------------------------------------------------------- */

function getClassCommentRows() {
  return sortStudents(state.students, state.records, 'order').map((student) => {
    const records = getStudentRecords(state.records, student.id);
    const comment = getCurrentComment(student, records);
    return {
      studentId: student.id,
      studentNo: student.studentNo || '',
      name: student.name,
      comment: comment.text,
      charCount: countCommentChars(comment.text),
      isManual: comment.isManual,
    };
  });
}

function setExportFeedback(message, tone = 'ok') {
  const el = document.getElementById('exportFeedback');
  if (!el) return;
  el.textContent = message;
  el.dataset.tone = tone;
  el.classList.add('is-visible');
}

function openClassExportSheet() {
  if (!state.students.length) {
    showToast('还没有学生可以导出');
    return;
  }
  hideToast();
  sheetCtx = { type: 'export' };
  const rows = getClassCommentRows();
  const manualCount = rows.filter((row) => row.isManual).length;
  paintSheet(`${sheetHeaderHTML('导出全班评语', `共 ${rows.length} 位学生 · 按当前展示的评语导出`)}
    <div class="sheet-body export-sheet-body">
      <div class="export-summary">
        <div class="export-stat"><strong>${rows.length}</strong><span>位学生</span></div>
        <div class="export-stat"><strong>${rows.length - manualCount}</strong><span>自动生成</span></div>
        <div class="export-stat"><strong>${manualCount}</strong><span>已手动修改</span></div>
      </div>
      <p class="export-help">每位学生按当前展示的评语导出：手动修改过的优先，其余按照各自选定的语气、篇幅与称呼实时生成；单条评语可在学生档案中单独复制。</p>
      <div class="export-actions">
        <button type="button" class="primary-btn" data-action="copy-class-comments">${icon('i-copy')}一键复制全班评语</button>
        <div class="export-download-row">
          <button type="button" class="ghost-btn" data-action="download-class-txt">${icon('i-download')}下载 TXT</button>
          <button type="button" class="ghost-btn" data-action="download-class-csv">${icon('i-download')}下载 CSV</button>
        </div>
      </div>
      <p class="export-feedback" id="exportFeedback" role="status" aria-live="polite"></p>
      <div class="export-list-head"><strong>导出名单</strong><span>CSV 列：学号、姓名、评语、字数</span></div>
      <div class="export-list">
        ${rows
          .map(
            (row) => `<div class="export-row">
              <div class="export-row-name">
                <span class="export-row-no">${esc(row.studentNo || '—')}</span>
                <strong>${esc(row.name)}</strong>
                ${row.isManual ? '<span class="export-manual-pill">手动</span>' : ''}
              </div>
              <span class="export-row-count">${row.charCount} 字</span>
            </div>`,
          )
          .join('')}
      </div>
    </div>`);
}

async function copyAllClassComments() {
  const rows = getClassCommentRows();
  if (!rows.length) {
    setExportFeedback('当前没有学生可以导出。', 'error');
    return;
  }
  const ok = await copyText(buildCommentBlocks(rows));
  setExportFeedback(
    ok ? `已复制全班 ${rows.length} 位学生的评语到剪贴板。` : '复制失败，请尝试下载 TXT 文件。',
    ok ? 'ok' : 'error',
  );
}

function downloadTextFile(filename, content, mime) {
  const blob = new Blob(['\uFEFF', content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function downloadClassComments(format) {
  const rows = getClassCommentRows();
  if (!rows.length) {
    setExportFeedback('当前没有学生可以导出。', 'error');
    return;
  }
  const date = formatBackupDate();
  if (format === 'csv') {
    downloadTextFile(`小满评语_全班评语_${date}.csv`, buildCsv(rows), 'text/csv;charset=utf-8');
    setExportFeedback(`已生成 CSV 文件（${rows.length} 位学生，含学号、姓名、评语、字数）。`);
  } else {
    downloadTextFile(
      `小满评语_全班评语_${date}.txt`,
      buildTxt(rows, { className: state.classInfo.name, exportedAt: new Date() }),
      'text/plain;charset=utf-8',
    );
    setExportFeedback(`已生成 TXT 文件（${rows.length} 位学生）。`);
  }
}

/* -------------------------------------------------------------------------- */
/*                                 底部抽屉工具                               */
/* -------------------------------------------------------------------------- */

function paintSheet(html, { keepScroll = false } = {}) {
  const oldBody = sheet.querySelector('.sheet-body');
  const scrollTop = keepScroll && oldBody ? oldBody.scrollTop : 0;
  sheet.innerHTML = html;
  if (!sheet.open) sheet.showModal();
  document.documentElement.classList.add('sheet-open');
  if (keepScroll) {
    const newBody = sheet.querySelector('.sheet-body');
    if (newBody) newBody.scrollTop = scrollTop;
  }
}

function closeSheet() {
  if (sheet.open) sheet.close();
}

function sheetHeaderHTML(title, subtitle = '') {
  return `<div class="sheet-head">
    <div class="sheet-grabber"></div>
    <div class="sheet-head-row">
      <div class="sheet-heading">
        <h2 id="sheetTitle" class="sheet-title">${esc(title)}</h2>
        ${subtitle ? `<p class="sheet-subtitle">${esc(subtitle)}</p>` : ''}
      </div>
      <button type="button" class="sheet-close" data-action="close-sheet" aria-label="关闭">${icon('i-close')}</button>
    </div>
  </div>`;
}

function showToast(message, actions = [], { duration = 5600 } = {}) {
  clearTimeout(ui.toastTimer);
  if (!actions.some((action) => action.action === 'toast-undo')) {
    ui.lastQuickRecordId = null;
  }
  const buttons = actions.length
    ? `<div class="toast-actions">${actions
        .map((action) => `<button type="button" class="toast-btn" data-action="${esc(action.action)}">${esc(action.label)}</button>`)
        .join('')}</div>`
    : '';
  toastRegion.innerHTML = `<div class="toast" role="status"><span class="toast-msg">${esc(message)}</span>${buttons}</div>`;
  ui.toastTimer = setTimeout(() => {
    hideToast();
    ui.lastQuickRecordId = null;
  }, duration);
}

function hideToast() {
  clearTimeout(ui.toastTimer);
  toastRegion.innerHTML = '';
}

function openConfirm({ title, message, confirmLabel = '确认', cancelLabel = '取消', danger = false, onConfirm }) {
  sheetCtx = { type: 'confirm', onConfirm };
  paintSheet(`${sheetHeaderHTML(title)}
    <div class="sheet-body confirm-body">
      <span class="confirm-icon${danger ? ' is-danger' : ''}">${icon(danger ? 'i-alert' : 'i-info')}</span>
      <p class="confirm-copy">${esc(message)}</p>
    </div>
    <div class="sheet-footer">
      <button type="button" class="ghost-btn" data-action="close-sheet">${esc(cancelLabel)}</button>
      <button type="button" class="primary-btn${danger ? ' is-danger' : ''}" data-action="confirm-sheet">${esc(confirmLabel)}</button>
    </div>`);
}

/* -------------------------------------------------------------------------- */
/*                                   排序抽屉                                 */
/* -------------------------------------------------------------------------- */

function openSortSheet() {
  sheetCtx = { type: 'sort' };
  const options = SORT_OPTIONS.map(
    (option) => `<button type="button" class="option-row${ui.sort === option.id ? ' is-active' : ''}" data-action="set-sort" data-sort="${option.id}">
      <span class="option-main"><span class="option-title">${option.title}</span><span class="option-desc">${option.desc}</span></span>
      <span class="option-check">${icon('i-check')}</span>
    </button>`,
  ).join('');
  paintSheet(`${sheetHeaderHTML('名单排序', '按你习惯的方式查看班级名单')}
    <div class="sheet-body"><div class="option-list" role="group" aria-label="排序方式">${options}</div></div>`);
}

/* -------------------------------------------------------------------------- */
/*                                   导入抽屉                                 */
/* -------------------------------------------------------------------------- */

function importSubmitLabel(ctx) {
  if (ctx.mode === 'append' && state.students.length) return '追加导入';
  if (state.isDemo) return '导入并替换示例';
  return state.students.length ? '替换并导入' : '导入名单';
}

function importModeOptionsHTML(ctx) {
  if (!state.students.length) return '';
  const studentCount = state.students.length;
  const recordCount = state.records.length;
  const replaceTitle = state.isDemo ? '替换示例班级' : '替换现有名单';
  const replaceDesc = state.isDemo
    ? '导入后清除示例学生和示例记录，从自己的班级开始。'
    : `清空现有 ${studentCount} 位学生${recordCount ? `和 ${recordCount} 条记录` : ''}，再导入新名单。`;
  const appendTitle = state.isDemo ? '追加到示例班级' : '追加到现有名单';
  const appendDesc = state.isDemo
    ? '保留示例学生和记录，只把新学生加进来。'
    : '保留现有学生和记录，重复的学生会自动跳过。';
  const replace = `<label class="radio-card${ctx.mode === 'replace' ? ' is-active' : ''}" data-import-mode="replace">
    <input type="radio" name="importMode" value="replace" ${ctx.mode === 'replace' ? 'checked' : ''} />
    <span class="radio-mark"></span>
    <span class="radio-copy"><strong>${replaceTitle}</strong><small>${replaceDesc}</small></span>
  </label>`;
  const append = `<label class="radio-card${ctx.mode === 'append' ? ' is-active' : ''}" data-import-mode="append">
    <input type="radio" name="importMode" value="append" ${ctx.mode === 'append' ? 'checked' : ''} />
    <span class="radio-mark"></span>
    <span class="radio-copy"><strong>${appendTitle}</strong><small>${appendDesc}</small></span>
  </label>`;
  return `<div class="import-modes" role="radiogroup" aria-label="导入方式">${state.isDemo ? replace + append : append + replace}</div>`;
}

function importPreviewHTML(ctx) {
  const { entries, skipped, duplicates } = ctx.parsed;
  if (!ctx.text.trim()) {
    return `<div class="preview-empty">${icon('i-info')}<span>粘贴后会自动识别学号和姓名，一行一个。</span></div>`;
  }
  if (!entries.length) {
    return `<div class="preview-empty">${icon('i-alert')}<span>还没有识别到姓名，请检查一下格式。</span></div>`;
  }
  const meta = [];
  if (skipped) meta.push(`跳过 ${skipped} 行`);
  if (duplicates) meta.push(`去重 ${duplicates} 行`);
  return `<div class="preview-head">
      <strong>识别到 ${entries.length} 位学生</strong>
      ${meta.length ? `<span class="preview-meta">${meta.join(' · ')}</span>` : ''}
    </div>
    <div class="preview-chips">${entries
      .map(
        (entry) =>
          `<span class="preview-chip">${entry.studentNo ? `<b>${esc(entry.studentNo)}</b>` : ''}${esc(entry.name)}</span>`,
      )
      .join('')}</div>`;
}

function importWarningHTML(ctx) {
  if (ctx.mode === 'replace' && !state.isDemo && state.records.length) {
    return `<div class="import-warning">${icon('i-alert')}<span>替换会同时清空现有的 ${state.records.length} 条记录，且无法恢复。</span></div>`;
  }
  if (ctx.mode === 'append' && state.students.length) {
    return `<p class="sheet-note">与现有名单重复的学生会自动跳过。</p>`;
  }
  return '';
}

function paintImportSheet({ keepScroll = false } = {}) {
  const ctx = sheetCtx;
  if (ctx?.type !== 'import') return;
  paintSheet(
    `${sheetHeaderHTML('导入班级名单', '粘贴名单，一行一个，可带学号')}
      <div class="sheet-body">
        <div class="sheet-section">
          <textarea id="importText" class="field-textarea import-textarea" maxlength="8000" placeholder="01 张三&#10;02 李四&#10;王五" aria-label="粘贴班级名单" spellcheck="false" autocomplete="off">${esc(ctx.text)}</textarea>
        </div>
        <div id="importPreview" class="import-preview" aria-live="polite">${importPreviewHTML(ctx)}</div>
        <div id="importModes">${importModeOptionsHTML(ctx)}</div>
        <div id="importWarning">${importWarningHTML(ctx)}</div>
        <p class="sheet-note">支持学号在前或在后，例如「01 张三」「张三 01」「张三（01）」。重复的姓名会自动去重。</p>
      </div>
      <div class="sheet-footer">
        <button type="button" class="ghost-btn" data-action="close-sheet">取消</button>
        <button type="button" class="primary-btn" id="importSubmit" data-action="submit-import" ${ctx.parsed.entries.length ? '' : 'disabled'}>${icon('i-upload')}${esc(importSubmitLabel(ctx))}</button>
      </div>`,
    { keepScroll },
  );
}

function refreshImportPreview() {
  const ctx = sheetCtx;
  if (ctx?.type !== 'import') return;
  const preview = document.getElementById('importPreview');
  if (preview) preview.innerHTML = importPreviewHTML(ctx);
  const modes = document.getElementById('importModes');
  if (modes) modes.innerHTML = importModeOptionsHTML(ctx);
  const warning = document.getElementById('importWarning');
  if (warning) warning.innerHTML = importWarningHTML(ctx);
  const submit = document.getElementById('importSubmit');
  if (submit) {
    submit.disabled = !ctx.parsed.entries.length;
    submit.innerHTML = `${icon('i-upload')}${esc(importSubmitLabel(ctx))}`;
  }
}

function openImportSheet() {
  const hasStudents = state.students.length > 0;
  const mode = !state.isDemo && hasStudents ? 'append' : 'replace';
  sheetCtx = { type: 'import', mode, text: '', parsed: parseRoster('') };
  paintImportSheet();
  requestAnimationFrame(() => {
    const textarea = document.getElementById('importText');
    textarea?.focus({ preventScroll: true });
  });
}

function applyRosterImport(entries, mode) {
  const now = new Date().toISOString();
  let message = '';

  if (mode === 'replace') {
    const wasDemo = state.isDemo;
    if (wasDemo) state.classInfo.name = '我的班级';
    state.students = entries.map((entry, index) => makeStudent(entry, index));
    state.records = [];
    state.commentConfigs = {};
    state.isDemo = false;
    message = wasDemo ? `已导入 ${entries.length} 位同学，示例数据已清除` : `已导入 ${entries.length} 位同学`;
  } else {
    const { fresh, duplicates } = findNewRosterEntries(state.students, entries);
    if (!fresh.length) {
      closeSheet();
      showToast('名单里的学生都已经在了');
      return;
    }
    let nextOrder = state.students.reduce((max, student) => Math.max(max, student.order), -1) + 1;
    for (const entry of fresh) {
      const student = makeStudent(entry, nextOrder);
      student.createdAt = now;
      nextOrder += 1;
      state.students.push(student);
    }
    message = `已添加 ${fresh.length} 位同学${duplicates ? `，跳过 ${duplicates} 位重复学生` : ''}`;
  }

  saveState();
  resetTransientUi();
  closeSheet();
  if (!location.hash || location.hash === '#/home') {
    render();
  } else {
    location.hash = '#/home';
  }
  showToast(message);
}

function submitImport() {
  if (sheetCtx?.type !== 'import') return;
  const entries = sheetCtx.parsed.entries;
  if (!entries.length) return;
  const mode = sheetCtx.mode;
  if (mode === 'replace' && state.records.length) {
    openConfirm({
      title: '替换当前名单？',
      message: `这会清空现有的 ${state.students.length} 位学生和 ${state.records.length} 条记录，然后导入 ${entries.length} 位新学生。此操作无法恢复。`,
      confirmLabel: '确认替换',
      danger: true,
      onConfirm: () => applyRosterImport(entries, 'replace'),
    });
  } else {
    applyRosterImport(entries, mode);
  }
}

/* -------------------------------------------------------------------------- */
/*                                  记录抽屉                                  */
/* -------------------------------------------------------------------------- */

function recordSheetHTML(ctx) {
  const student = getStudentById(ctx.studentId);
  if (!student) return '';
  const isEdit = ctx.mode === 'edit';
  const count = ctx.selected.size;
  const group = catalog.groupById.get(ctx.category) || catalog.groupById.get('learning') || TAG_GROUPS[0];
  const tabs = TAG_GROUPS.map(
    (item) => `<button type="button" class="cat-tab${item.id === ctx.category ? ' is-active' : ''}" aria-pressed="${item.id === ctx.category}" data-action="sheet-cat" data-cat="${item.id}">
      <span class="cat-dot"></span>${item.name}
    </button>`,
  ).join('');
  const visibleTagDefs = group.tags.filter((tag) => !tag.hidden);
  const tags = visibleTagDefs.length
    ? visibleTagDefs
        .map((tag) => {
          const selected = ctx.selected.has(tag.key);
          return `<button type="button" class="tag-chip${selected ? ' is-selected' : ''}" role="checkbox" aria-checked="${selected}" data-action="sheet-tag" data-key="${esc(tag.key)}">
            <span class="chip-dot"></span><span>${esc(tag.label)}</span><span class="chip-check">${selected ? icon('i-check') : ''}</span>
          </button>`;
        })
        .join('')
    : `<div class="tag-empty">${icon('i-tag')}<span>这个分类暂时没有可用的词条，可在「词库」中添加或恢复。</span></div>`;
  const hiddenSelectedCount = [...ctx.selected].filter((key) => catalog.tagIndex.get(key)?.hidden).length;
  const noteLength = ctx.note.length;

  return `${sheetHeaderHTML(isEdit ? '编辑记录' : '详细记录', `${student.name}${student.studentNo ? ` · 学号 ${student.studentNo}` : ''}`)}
    <div class="sheet-body">
      ${
        ctx.noteFocus
          ? `<div class="note-callout">${icon('i-note')}<span>补一句说明，保存后评语会自动同步。</span></div>`
          : ''
      }
      <div class="sheet-section">
        <div class="sheet-section-head">
          <h3 class="sheet-section-title">选择表现词</h3>
          <span class="sheet-section-meta" id="sheetTagCount">已选 ${count} 个</span>
        </div>
        <div class="category-tabs" role="group" aria-label="选择表现分类">${tabs}</div>
        <div class="tag-cloud" data-cat="${ctx.category}">${tags}</div>
        ${hiddenSelectedCount ? `<p class="sheet-note">已保留 ${hiddenSelectedCount} 个隐藏 / 历史词条；它们不会出现在选词面板中。</p>` : ''}
      </div>
      <div class="sheet-section">
        <div class="sheet-section-head">
          <h3 class="sheet-section-title"><label for="sheetNote">备注</label></h3>
          <span class="sheet-section-meta" id="sheetNoteCount">${noteLength}/${NOTE_MAX_LENGTH}</span>
        </div>
        <textarea id="sheetNote" class="field-textarea" maxlength="${NOTE_MAX_LENGTH}" placeholder="写一句当时的场景或小事（选填）" aria-label="记录备注">${esc(ctx.note)}</textarea>
        <p class="sheet-note">${
          state.settings.includeNotesInComment
            ? '已开启备注写入：评语会按篇幅选取最近 1–3 条备注作为事例。'
            : '备注默认不会写进评语，可在「设置」中开启。'
        }</p>
      </div>
    </div>
    <div class="sheet-footer">
      ${
        isEdit
          ? `<button type="button" class="icon-btn danger-soft" data-action="delete-record" data-id="${esc(ctx.recordId)}" aria-label="删除这条记录">${icon('i-trash')}</button>`
          : `<button type="button" class="ghost-btn" data-action="close-sheet">取消</button>`
      }
      <button type="button" class="primary-btn" data-action="save-record" ${count ? '' : 'disabled'}>${icon('i-check')}${isEdit ? '保存修改' : '保存记录'}</button>
    </div>`;
}

function paintRecordSheet({ keepScroll = false } = {}) {
  if (sheetCtx?.type !== 'record') return;
  paintSheet(recordSheetHTML(sheetCtx), { keepScroll });
}

function openRecordSheet({ studentId = null, recordId = null, noteFocus = false } = {}) {
  const record = recordId ? getRecordById(recordId) : null;
  if (record) studentId = record.studentId;
  const student = getStudentById(studentId);
  if (!student) {
    showToast('这条记录对应的学生已经不存在了');
    return;
  }
  const selected = new Set(
    (record?.tags || [])
      .map((tag) => catalog.resolveTag(tag).key)
      .filter((key) => catalog.tagIndex.has(key)),
  );
  let category = record?.tags?.[0]?.category || ui.detailCategory[studentId] || 'learning';
  if (!CATEGORY_MAP.has(category)) category = 'learning';
  sheetCtx = {
    type: 'record',
    mode: record ? 'edit' : 'create',
    studentId,
    recordId: record?.id || null,
    selected,
    category,
    note: record?.note || '',
    noteFocus,
  };
  paintRecordSheet();

  if (noteFocus) {
    requestAnimationFrame(() => {
      const textarea = document.getElementById('sheetNote');
      if (!textarea) return;
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      textarea.scrollIntoView({ block: 'center' });
    });
  }
}

function saveRecordFromSheet() {
  if (sheetCtx?.type !== 'record') return;
  const ctx = sheetCtx;
  const tags = tagsFromKeys([...ctx.selected]);
  if (!tags.length) {
    showToast('请至少选择一个表现词');
    return;
  }
  const student = getStudentById(ctx.studentId);
  if (!student) {
    closeSheet();
    showToast('这名学生已经不存在了');
    return;
  }
  const now = new Date().toISOString();
  const note = cleanNote(ctx.note);
  const isEdit = ctx.mode === 'edit' && ctx.recordId;
  ui.detailCategory[ctx.studentId] = ctx.category;

  if (isEdit) {
    const record = getRecordById(ctx.recordId);
    if (!record) {
      closeSheet();
      showToast('这条记录已经不在了');
      return;
    }
    record.tags = tags;
    record.note = note;
    record.updatedAt = now;
  } else {
    state.records.push({
      id: newId('r'),
      studentId: ctx.studentId,
      tags,
      note,
      createdAt: now,
      updatedAt: now,
    });
  }

  saveState();
  closeSheet();
  render({ keepScroll: true });
  showToast(isEdit ? '记录已更新，评语已同步' : '记录已保存');
}

function askDeleteRecord(recordId) {
  const record = getRecordById(recordId);
  if (!record) {
    closeSheet();
    return;
  }
  const student = getStudentById(record.studentId);
  const labels = record.tags.map((tag) => catalog.resolveTag(tag).label).join('、');
  openConfirm({
    title: '删除这条记录？',
    message: `${student ? `${student.name}的` : ''}「${labels}」这条记录删除后无法恢复，相关评语也会自动更新。`,
    confirmLabel: '删除记录',
    danger: true,
    onConfirm: () => {
      state.records = state.records.filter((item) => item.id !== recordId);
      if (ui.lastQuickRecordId === recordId) ui.lastQuickRecordId = null;
      saveState();
      closeSheet();
      render({ keepScroll: true });
      showToast('记录已删除，评语已同步');
    },
  });
}

/* -------------------------------------------------------------------------- */
/*                                  学生抽屉                                  */
/* -------------------------------------------------------------------------- */

function openStudentSheet(studentId) {
  const student = getStudentById(studentId);
  if (!student) return;
  sheetCtx = { type: 'student', studentId };
  paintSheet(`${sheetHeaderHTML('编辑学生信息', '修改姓名或学号，不会影响已有记录')}
    <div class="sheet-body">
      <div class="form-field">
        <label class="field-label" for="studentNameInput">姓名</label>
        <input id="studentNameInput" class="text-input" type="text" maxlength="30" value="${esc(student.name)}" autocomplete="off" enterkeyhint="done" />
      </div>
      <div class="form-field">
        <label class="field-label" for="studentNoInput">学号（选填）</label>
        <input id="studentNoInput" class="text-input" type="text" maxlength="12" value="${esc(student.studentNo)}" placeholder="例如：01" autocomplete="off" inputmode="numeric" enterkeyhint="done" />
      </div>
      <p id="studentFormError" class="field-error" hidden></p>
      <button type="button" class="sheet-danger-link" data-action="delete-student" data-id="${esc(student.id)}">${icon('i-trash')}删除这名学生及其记录</button>
    </div>
    <div class="sheet-footer">
      <button type="button" class="ghost-btn" data-action="close-sheet">取消</button>
      <button type="button" class="primary-btn" data-action="save-student">${icon('i-check')}保存</button>
    </div>`);
  requestAnimationFrame(() => {
    const input = document.getElementById('studentNameInput');
    input?.focus({ preventScroll: true });
    input?.select?.();
  });
}

function saveStudentFromSheet() {
  if (sheetCtx?.type !== 'student') return;
  const student = getStudentById(sheetCtx.studentId);
  if (!student) {
    closeSheet();
    return;
  }
  const nameInput = document.getElementById('studentNameInput');
  const noInput = document.getElementById('studentNoInput');
  const errorEl = document.getElementById('studentFormError');
  const name = cleanLine(nameInput?.value, 30);
  if (!name) {
    if (errorEl) {
      errorEl.hidden = false;
      errorEl.textContent = '请填写学生姓名。';
    }
    nameInput?.focus();
    return;
  }
  student.name = name;
  student.studentNo = normalizeStudentNo(noInput?.value);
  saveState();
  closeSheet();
  render({ keepScroll: true });
  showToast('学生信息已更新');
}

function askDeleteStudent(studentId) {
  const student = getStudentById(studentId);
  if (!student) return;
  const count = state.records.filter((record) => record.studentId === studentId).length;
  openConfirm({
    title: '删除这名学生？',
    message: `将同时删除 ${student.name} 的全部 ${count} 条记录，且无法恢复。`,
    confirmLabel: '确认删除',
    danger: true,
    onConfirm: () => {
      state.students = state.students.filter((item) => item.id !== studentId).map((item, index) => ({ ...item, order: index }));
      state.records = state.records.filter((record) => record.studentId !== studentId);
      delete ui.detailCategory[studentId];
      if (state.commentConfigs) delete state.commentConfigs[studentId];
      ui.batch.selected = ui.batch.selected.filter((id) => id !== studentId);
      if (ui.lastQuickRecordId && !getRecordById(ui.lastQuickRecordId)) ui.lastQuickRecordId = null;
      ui.search = '';
      saveState();
      goHomeWithToast(`已删除 ${student.name}`);
    },
  });
}

/* -------------------------------------------------------------------------- */
/*                                  评语与点词                                */
/* -------------------------------------------------------------------------- */

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 继续尝试降级方案。
  }
  try {
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    helper.style.pointerEvents = 'none';
    document.body.appendChild(helper);
    helper.focus();
    helper.select();
    const ok = document.execCommand('copy');
    helper.remove();
    return ok;
  } catch {
    return false;
  }
}

async function copyComment(studentId) {
  const student = getStudentById(studentId);
  if (!student) return;
  const records = getStudentRecords(state.records, studentId);
  const { text } = getCurrentComment(student, records);
  const ok = await copyText(text);
  showToast(ok ? '评语已复制到剪贴板' : '复制失败，请长按评语手动复制');
}

function alternateComment(studentId) {
  if (ui.commentEditing?.studentId === studentId) return;
  const student = getStudentById(studentId);
  if (!student) return;
  const config = ensureCommentConfig(studentId);
  if (config.manualText !== null) return;
  config.variant = (config.variant + 1) % 3;
  saveState();
  render({ keepScroll: true });
}

function autoGrowCommentEditor(editor) {
  if (!editor) return;
  editor.style.height = 'auto';
  editor.style.height = `${Math.max(editor.scrollHeight, 200)}px`;
}

function startCommentEdit(studentId) {
  const student = getStudentById(studentId);
  if (!student) return;
  const records = getStudentRecords(state.records, studentId);
  const { text } = getCurrentComment(student, records);
  ui.commentEditing = { studentId, draft: text };
  render({ keepScroll: true });
  requestAnimationFrame(() => {
    const editor = document.getElementById('commentEditor');
    if (!editor) return;
    autoGrowCommentEditor(editor);
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(editor.value.length, editor.value.length);
    editor.scrollIntoView({ block: 'center' });
  });
}

function cancelCommentEdit() {
  ui.commentEditing = null;
  render({ keepScroll: true });
}

function saveCommentEdit() {
  const editing = ui.commentEditing;
  if (!editing) return;
  const text = cleanManualComment(editing.draft);
  if (!text) {
    showToast('评语内容不能为空');
    return;
  }
  const config = ensureCommentConfig(editing.studentId);
  config.manualText = text;
  config.manualUpdatedAt = new Date().toISOString();
  ui.commentEditing = null;
  saveState();
  render({ keepScroll: true });
  showToast('已保存手动修改，评语已标注「已手动修改」');
}

function restoreAutoComment(studentId) {
  if (ui.commentEditing?.studentId === studentId) return;
  if (!getStudentById(studentId)) return;
  const config = ensureCommentConfig(studentId);
  config.manualText = null;
  delete config.manualUpdatedAt;
  saveState();
  render({ keepScroll: true });
  showToast('已恢复自动生成');
}

function setCommentStyle(studentId, field, value) {
  if (!isCommentOptionValue(field, value)) return;
  if (ui.commentEditing?.studentId === studentId) return;
  if (!getStudentById(studentId)) return;
  const current = getEffectiveCommentConfig(studentId);
  if (current[field] === value) return;
  const config = ensureCommentConfig(studentId);
  const defaults = getDefaultCommentOptions();
  if (value === defaults[field]) delete config[field];
  else config[field] = value;
  config.variant = 0;
  config.manualText = null;
  delete config.manualUpdatedAt;
  saveState();
  render({ keepScroll: true });
}

function setDefaultCommentStyle(field, value) {
  if (!isCommentOptionValue(field, value)) return;
  const current = getDefaultCommentOptions();
  if (current[field] === value) return;
  state.settings.commentDefaults = normalizeCommentOptions({ ...current, [field]: value });
  saveState();
  render({ keepScroll: true });
}

function quickAddTag(studentId, key) {
  const student = getStudentById(studentId);
  const tag = catalog.getTagByKey(key);
  if (!student || !tag || tag.hidden) return;
  const now = new Date().toISOString();
  const record = {
    id: newId('r'),
    studentId,
    tags: [{ category: tag.category, label: tag.label }],
    note: '',
    createdAt: now,
    updatedAt: now,
  };
  state.records.push(record);
  saveState();
  ui.lastQuickRecordId = record.id;
  render({ keepScroll: true });
  showToast(
    `已记下「${tag.label}」`,
    [
      { label: '添加备注', action: 'toast-note' },
      { label: '撤销', action: 'toast-undo' },
    ],
    { duration: 6500 },
  );
}

function undoLastQuick() {
  const recordId = ui.lastQuickRecordId;
  if (!recordId || !getRecordById(recordId)) {
    hideToast();
    showToast('这条记录已经不在了');
    return;
  }
  state.records = state.records.filter((record) => record.id !== recordId);
  ui.lastQuickRecordId = null;
  saveState();
  hideToast();
  render({ keepScroll: true });
  showToast('已撤销这条记录');
}

function addNoteToLastQuick() {
  const recordId = ui.lastQuickRecordId;
  if (!recordId || !getRecordById(recordId)) {
    hideToast();
    showToast('这条记录已经不在了');
    return;
  }
  ui.lastQuickRecordId = null;
  hideToast();
  openRecordSheet({ recordId, noteFocus: true });
}

/* -------------------------------------------------------------------------- */
/*                                  批量记录                                  */
/* -------------------------------------------------------------------------- */

function saveBatch() {
  const ids = [...new Set(ui.batch.selected)].filter((id) => getStudentById(id));
  const tags = tagsFromKeys(ui.batch.tags);
  if (!ids.length || !tags.length) {
    showToast('请先选择学生和表现词');
    return;
  }
  const now = new Date().toISOString();
  const note = cleanNote(ui.batch.note);
  for (const studentId of ids) {
    state.records.push({
      id: newId('r'),
      studentId,
      tags: tags.map((tag) => ({ ...tag })),
      note,
      createdAt: now,
      updatedAt: now,
    });
  }
  saveState();
  resetBatch();
  render({ keepScroll: true });
  showToast(`已为 ${ids.length} 位同学记下这次表现`, [{ label: '查看记录', action: 'go-history' }], {
    duration: 6200,
  });
}

/* -------------------------------------------------------------------------- */
/*                                  设置相关                                  */
/* -------------------------------------------------------------------------- */

function toggleNotesSetting() {
  state.settings.includeNotesInComment = !state.settings.includeNotesInComment;
  saveState();
  render({ keepScroll: true });
  showToast(state.settings.includeNotesInComment ? '已开启：备注会作为事例写入评语' : '已关闭：备注不再写入评语');
}

function saveClassName(input) {
  const value = cleanLine(input?.value, 24);
  if (!value) {
    if (input) input.value = state.classInfo.name;
    showToast('班级名称不能为空');
    return;
  }
  if (value === state.classInfo.name) return;
  state.classInfo.name = value;
  if (input) input.value = value;
  saveState();
  showToast('班级名称已更新');
}

function exportBackup() {
  const json = JSON.stringify(buildBackup(state), null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `小满评语_备份_${formatBackupDate()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  showToast('数据备份已生成，请保存好文件');
}

function applyBackupState(nextState) {
  state = nextState;
  rebuildCatalog();
  applyTheme();
  saveState();
  resetTransientUi();
  goHomeWithToast(`已从备份恢复 ${state.students.length} 位学生、${state.records.length} 条记录`);
}

async function handleBackupFile(file) {
  if (!file) return;
  let nextState = null;
  try {
    const text = await file.text();
    nextState = parseBackup(text);
  } catch {
    nextState = null;
  }
  backupFileInput.value = '';
  if (!nextState) {
    showToast('备份文件无法识别，请确认选择的是小满评语导出的 JSON 文件');
    return;
  }
  if (state.students.length || state.records.length) {
    openConfirm({
      title: '导入这份备份？',
      message: `备份里有 ${nextState.students.length} 位学生、${nextState.records.length} 条记录。导入后会替换当前班级的全部数据。`,
      confirmLabel: '导入备份',
      onConfirm: () => applyBackupState(nextState),
    });
  } else {
    applyBackupState(nextState);
  }
}

function confirmRestoreDemo() {
  const message = state.isDemo
    ? '这会把示例班级恢复到最初的样子，你在示例里新增或修改的记录都会被重置。'
    : '这会把当前班级替换为示例班级，现有的学生、记录和设置都会被移除。建议先导出备份。';
  openConfirm({
    title: '恢复示例班级？',
    message,
    confirmLabel: '恢复示例',
    danger: !state.isDemo,
    onConfirm: () => {
      state = createDemoState();
      rebuildCatalog();
      applyTheme();
      saveState();
      resetTransientUi();
      goHomeWithToast('已恢复示例班级');
    },
  });
}

function confirmClearAll() {
  openConfirm({
    title: '清空全部数据？',
    message: '所有学生、记录和设置都会被删除，且无法恢复。建议先导出备份。',
    confirmLabel: '确认清空',
    danger: true,
    onConfirm: () => {
      state = blankState();
      rebuildCatalog();
      applyTheme();
      saveState();
      resetTransientUi();
      goHomeWithToast('已清空所有数据，可以重新开始了');
    },
  });
}

/* -------------------------------------------------------------------------- */
/*                                  事件分发                                  */
/* -------------------------------------------------------------------------- */

function runConfirm() {
  if (sheetCtx?.type !== 'confirm') return;
  const callback = sheetCtx.onConfirm;
  closeSheet();
  if (typeof callback === 'function') callback();
}

function handleActionClick(event) {
  if (!toastRegion.querySelector('.toast-actions')) hideToast();
  const el = event.target.closest?.('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id;

  switch (action) {
    case 'open-import':
      openImportSheet();
      break;
    case 'go-home':
      navigate('#/home');
      break;
    case 'toggle-theme':
      toggleThemeSetting();
      break;
    case 'open-sort':
      openSortSheet();
      break;
    case 'set-sort':
      if (SORT_LABELS[el.dataset.sort]) {
        ui.sort = el.dataset.sort;
        closeSheet();
        render({ keepScroll: true });
      }
      break;
    case 'close-sheet':
      closeSheet();
      break;
    case 'confirm-sheet':
      runConfirm();
      break;
    case 'toggle-attention':
      ui.attentionExpanded = !ui.attentionExpanded;
      render({ keepScroll: true });
      break;
    case 'clear-roster-search': {
      ui.search = '';
      const input = document.getElementById('rosterSearch');
      if (input) {
        input.value = '';
        refreshRoster();
        input.focus();
      }
      break;
    }
    case 'detail-category':
      if (CATEGORY_MAP.has(el.dataset.cat)) {
        ui.detailCategory[id] = el.dataset.cat;
        render({ keepScroll: true });
      }
      break;
    case 'quick-tag':
      quickAddTag(id, el.dataset.key);
      break;
    case 'open-full-record':
      openRecordSheet({ studentId: id });
      break;
    case 'alternate-comment':
      alternateComment(id);
      break;
    case 'edit-comment':
      startCommentEdit(id);
      break;
    case 'cancel-comment-edit':
      cancelCommentEdit();
      break;
    case 'save-comment-edit':
      saveCommentEdit();
      break;
    case 'restore-auto-comment':
      restoreAutoComment(id);
      break;
    case 'comment-style-tone':
      setCommentStyle(id, 'tone', el.dataset.value);
      break;
    case 'comment-style-length':
      setCommentStyle(id, 'length', el.dataset.value);
      break;
    case 'comment-style-salutation':
      setCommentStyle(id, 'salutation', el.dataset.value);
      break;
    case 'default-style-tone':
      setDefaultCommentStyle('tone', el.dataset.value);
      break;
    case 'default-style-length':
      setDefaultCommentStyle('length', el.dataset.value);
      break;
    case 'default-style-salutation':
      setDefaultCommentStyle('salutation', el.dataset.value);
      break;
    case 'open-class-export':
      openClassExportSheet();
      break;
    case 'copy-class-comments':
      copyAllClassComments();
      break;
    case 'download-class-txt':
      downloadClassComments('txt');
      break;
    case 'download-class-csv':
      downloadClassComments('csv');
      break;
    case 'open-add-tag':
      openTagEditorSheet();
      break;
    case 'edit-custom-tag':
      openTagEditorSheet({ tagId: id });
      break;
    case 'delete-custom-tag':
      askDeleteCustomTag(id);
      break;
    case 'save-custom-tag':
      saveCustomTagFromSheet();
      break;
    case 'toggle-builtin-tag':
      toggleBuiltinTag(el.dataset.key);
      break;
    case 'copy-comment':
      copyComment(id);
      break;
    case 'edit-student':
      openStudentSheet(id);
      break;
    case 'save-student':
      saveStudentFromSheet();
      break;
    case 'delete-student':
      askDeleteStudent(id);
      break;
    case 'edit-record':
      openRecordSheet({ recordId: id });
      break;
    case 'delete-record':
      askDeleteRecord(id);
      break;
    case 'save-record':
      saveRecordFromSheet();
      break;
    case 'sheet-cat':
      if (sheetCtx?.type === 'record' && CATEGORY_MAP.has(el.dataset.cat)) {
        sheetCtx.category = el.dataset.cat;
        paintRecordSheet({ keepScroll: true });
      }
      break;
    case 'sheet-tag':
      if (sheetCtx?.type === 'record' && el.dataset.key) {
        if (sheetCtx.selected.has(el.dataset.key)) sheetCtx.selected.delete(el.dataset.key);
        else if (catalog.tagIndex.has(el.dataset.key) && !catalog.tagIndex.get(el.dataset.key).hidden) {
          sheetCtx.selected.add(el.dataset.key);
        }
        paintRecordSheet({ keepScroll: true });
      }
      break;
    case 'submit-import':
      submitImport();
      break;
    case 'toast-note':
      addNoteToLastQuick();
      break;
    case 'toast-undo':
      undoLastQuick();
      break;
    case 'go-history':
      hideToast();
      navigate('#/history');
      break;
    case 'history-category': {
      ui.history.category = el.dataset.cat || 'all';
      const row = el.closest('.filter-row');
      row?.querySelectorAll('.filter-chip').forEach((chip) => {
        const active = chip === el;
        chip.classList.toggle('is-active', active);
        chip.setAttribute('aria-pressed', String(active));
      });
      refreshHistoryFeed();
      break;
    }
    case 'clear-history-search': {
      ui.history.query = '';
      const input = document.getElementById('historySearch');
      if (input) {
        input.value = '';
        refreshHistoryFeed();
        input.focus();
      }
      break;
    }
    case 'clear-history-filters':
      ui.history = { query: '', category: 'all' };
      render({ keepScroll: true });
      document.getElementById('historySearch')?.focus();
      break;
    case 'batch-toggle': {
      const selected = ui.batch.selected;
      ui.batch.selected = selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id];
      render({ keepScroll: true });
      break;
    }
    case 'batch-select-all':
      ui.batch.selected = [...state.students].sort((a, b) => a.order - b.order).map((student) => student.id);
      render({ keepScroll: true });
      break;
    case 'batch-clear':
      ui.batch.selected = [];
      render({ keepScroll: true });
      break;
    case 'batch-preset': {
      const preset = getBatchPreset(el.dataset.preset);
      if (!preset) break;
      const alreadyActive = preset.tags.every((key) => ui.batch.tags.includes(key));
      if (alreadyActive) {
        ui.batch.tags = ui.batch.tags.filter((key) => !preset.tags.includes(key));
      } else {
        ui.batch.tags = [...new Set([...ui.batch.tags, ...preset.tags])];
        const firstTag = catalog.getTagByKey(preset.tags[0]);
        if (firstTag) ui.batch.category = firstTag.category;
      }
      render({ keepScroll: true });
      break;
    }
    case 'batch-cat':
      if (CATEGORY_MAP.has(el.dataset.cat)) {
        ui.batch.category = el.dataset.cat;
        render({ keepScroll: true });
      }
      break;
    case 'batch-tag': {
      const key = el.dataset.key;
      const tag = catalog.getTagByKey(key);
      if (!tag || tag.hidden) break;
      const set = new Set(ui.batch.tags);
      if (set.has(key)) set.delete(key);
      else {
        set.add(key);
        ui.batch.category = tag.category;
      }
      ui.batch.tags = [...set];
      render({ keepScroll: true });
      break;
    }
    case 'batch-clear-tags':
      ui.batch.tags = [];
      render({ keepScroll: true });
      break;
    case 'batch-save':
      saveBatch();
      break;
    case 'toggle-notes':
      toggleNotesSetting();
      break;
    case 'export-data':
      exportBackup();
      break;
    case 'import-backup':
      backupFileInput.value = '';
      backupFileInput.click();
      break;
    case 'restore-demo':
      confirmRestoreDemo();
      break;
    case 'clear-all':
      confirmClearAll();
      break;
    case 'restore-demo-quick':
      state = createDemoState();
      rebuildCatalog();
      applyTheme();
      saveState();
      resetTransientUi();
      goHomeWithToast('已载入示例班级');
      break;
    default:
      break;
  }
}

function handleInput(event) {
  const el = event.target;
  switch (el.id) {
    case 'rosterSearch':
      ui.search = el.value;
      refreshRoster();
      break;
    case 'historySearch':
      ui.history.query = el.value;
      refreshHistoryFeed();
      break;
    case 'batchNote':
      ui.batch.note = el.value;
      {
        const count = document.getElementById('batchNoteCount');
        if (count) count.textContent = `${el.value.length}/${NOTE_MAX_LENGTH}`;
      }
      break;
    case 'sheetNote':
      if (sheetCtx?.type === 'record') {
        sheetCtx.note = el.value;
        const count = document.getElementById('sheetNoteCount');
        if (count) count.textContent = `${el.value.length}/${NOTE_MAX_LENGTH}`;
      }
      break;
    case 'commentEditor':
      if (ui.commentEditing && ui.commentEditing.studentId) {
        ui.commentEditing.draft = el.value;
        autoGrowCommentEditor(el);
        const count = document.getElementById('commentCount');
        if (count) count.textContent = `共 ${countCommentChars(el.value)} 字`;
        const saveButton = document.getElementById('commentSaveEdit');
        if (saveButton) saveButton.disabled = !el.value.trim();
      }
      break;
    case 'tagLabelInput':
      if (sheetCtx?.type === 'tag-editor') sheetCtx.label = el.value;
      break;
    case 'tagPhraseInput':
      if (sheetCtx?.type === 'tag-editor') sheetCtx.phrase = el.value;
      break;
    case 'tagAdviceInput':
      if (sheetCtx?.type === 'tag-editor') sheetCtx.customAdvice = el.value;
      break;
    case 'importText':
      if (sheetCtx?.type === 'import') {
        sheetCtx.text = el.value;
        sheetCtx.parsed = parseRoster(el.value);
        refreshImportPreview();
      }
      break;
    default:
      break;
  }
}

function handleChange(event) {
  const el = event.target;
  if (el.id === 'classNameInput') {
    saveClassName(el);
  } else if (el.id === 'backupFile') {
    handleBackupFile(el.files?.[0]);
  } else if (el.name === 'importMode' && sheetCtx?.type === 'import') {
    sheetCtx.mode = el.value === 'append' ? 'append' : 'replace';
    refreshImportPreview();
  } else if (el.id === 'tagCategorySelect' && sheetCtx?.type === 'tag-editor') {
    readTagEditorFields();
    sheetCtx.category = el.value;
    paintTagEditorSheet({ keepScroll: true });
  }
}

function handleKeydown(event) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const item = event.target.closest?.('.record-item[role="button"]');
  if (item && document.activeElement === item) {
    event.preventDefault();
    item.click();
  }
}

/* -------------------------------------------------------------------------- */
/*                                  启动应用                                  */
/* -------------------------------------------------------------------------- */

document.addEventListener('click', handleActionClick);
document.addEventListener('input', handleInput);
document.addEventListener('change', handleChange);
document.addEventListener('keydown', handleKeydown);

sheet.addEventListener('click', (event) => {
  if (event.target === sheet) closeSheet();
});

sheet.addEventListener('close', () => {
  sheetCtx = null;
  document.documentElement.classList.remove('sheet-open');
});

window.addEventListener('hashchange', () => {
  if (sheet.open) closeSheet();
  ui.commentEditing = null;
  render();
});

if (!location.hash) history.replaceState(null, '', '#/home');
render();

if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('[小满评语] Service Worker 注册失败', error);
    });
  });
}
