import {
  ATTENTION_CATEGORY,
  TAG_GROUPS,
  TAG_INDEX,
  resolveTag,
} from './tags.js';
import { isCommentOptionValue, normalizeCommentOptions } from './comment.js';

export const STATE_VERSION = 3;
export const STORAGE_KEY = 'xiaoman-review:v1';
export const NOTE_MAX_LENGTH = 300;
export const MANUAL_COMMENT_MAX_LENGTH = 4000;
export const TAG_LABEL_MAX_LENGTH = 24;
export const TAG_PHRASE_MAX_LENGTH = 60;
export const TAG_ADVICE_MAX_LENGTH = 180;

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

/* -------------------------------------------------------------------------- */
/*                                  基础工具                                   */
/* -------------------------------------------------------------------------- */

export function newId(prefix = 'id') {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `${prefix}_${uuid}`;
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function toHalfWidth(value) {
  return String(value ?? '')
    .replace(/[\uFF10-\uFF19]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ');
}

export function cleanLine(value, maxLength = 40) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function cleanNote(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, NOTE_MAX_LENGTH);
}

/** 手动修改后的评语：保留换行，限制最大长度，避免误粘贴超长文本撑坏存储。 */
export function cleanManualComment(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, MANUAL_COMMENT_MAX_LENGTH);
}

/** 自定义词的名称 / 评语写法：折叠空白、去掉末尾标点，再限制长度。 */
export function cleanTagText(value, maxLength = TAG_PHRASE_MAX_LENGTH) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[。！？!?；;，,、]+$/g, '')
    .trim()
    .slice(0, maxLength);
}

/** 学号：保留用户的前导 0；只有单个数字时补成 01 这种两位数。 */
export function normalizeStudentNo(value) {
  const text = toHalfWidth(value).trim().replace(/\s+/g, '');
  if (!text) return '';
  if (/^\d$/.test(text)) return text.padStart(2, '0');
  return text.slice(0, 12);
}

export function rosterKey(entry) {
  const studentNo = normalizeStudentNo(entry.studentNo);
  if (studentNo) return `no:${/^\d+$/.test(studentNo) ? Number(studentNo) : studentNo.toLowerCase()}`;
  return `name:${String(entry.name || '').trim().toLowerCase()}`;
}

function isValidDateString(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function dateOr(value, fallback) {
  return isValidDateString(value) ? new Date(Date.parse(value)).toISOString() : fallback;
}

/* -------------------------------------------------------------------------- */
/*                                  名单解析                                   */
/* -------------------------------------------------------------------------- */

/**
 * 解析粘贴的名单：一行一个，支持「01 张三」「1. 张三」「张三 01」「张三（01）」等写法。
 * @returns {{entries: {studentNo:string, name:string}[], skipped:number, duplicates:number, lines:number}}
 */
export function parseRoster(text) {
  const entries = [];
  const seen = new Set();
  let skipped = 0;
  let duplicates = 0;
  let lines = 0;

  for (const rawLine of toHalfWidth(text).split(/\r?\n/)) {
    let line = rawLine.replace(/\u00a0/g, ' ').trim();
    if (!line) continue;
    lines += 1;
    line = line.replace(/^(?:[-*•·]\s+)/, '').trim();

    let studentNo = '';
    let name = '';

    // 01 张三 / 1. 张三 / 01、张三 / 01：张三 / 01-张三
    let match = line.match(/^(\d{1,6})\s*[.、．,，:：\-—)）]\s*(.+)$/);
    if (!match) match = line.match(/^(\d{1,6})\s+(.+)$/);

    if (match) {
      studentNo = normalizeStudentNo(match[1]);
      name = match[2];
    } else {
      // 张三 01 / 张三（01） / 张三(01)
      match = line.match(/^(.+?)\s*(?:[（(]\s*(\d{1,6})\s*[)）]|\s+(\d{1,6}))\s*$/);
      if (match) {
        name = match[1];
        studentNo = normalizeStudentNo(match[2] || match[3]);
      } else {
        name = line;
      }
    }

    name = String(name || '')
      .replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    // 只有数字、没有名字的行不当作学生。
    if (!name || /^\d+$/.test(name)) {
      skipped += 1;
      continue;
    }

    const entry = { studentNo, name: name.slice(0, 30) };
    const key = rosterKey(entry);
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    entries.push(entry);
  }

  return { entries, skipped, duplicates, lines };
}

/** 追加导入时跳过已存在的学生。 */
export function findNewRosterEntries(existingStudents, entries) {
  const existing = new Set(existingStudents.map(rosterKey));
  const fresh = [];
  let duplicates = 0;
  for (const entry of entries) {
    const key = rosterKey(entry);
    if (existing.has(key)) {
      duplicates += 1;
      continue;
    }
    existing.add(key);
    fresh.push(entry);
  }
  return { fresh, duplicates };
}

/* -------------------------------------------------------------------------- */
/*                                学生与记录工具                               */
/* -------------------------------------------------------------------------- */

export function makeStudent(entry, index) {
  return {
    id: newId('s'),
    name: cleanLine(entry.name, 30),
    studentNo: normalizeStudentNo(entry.studentNo),
    order: index,
    createdAt: new Date().toISOString(),
  };
}

export function makeRecord({ studentId, tags, note = '', createdAt = new Date().toISOString() }) {
  return {
    id: newId('r'),
    studentId,
    tags: tags.map((tag) => ({ category: tag.category, label: tag.label })),
    note: cleanNote(note),
    createdAt,
    updatedAt: createdAt,
  };
}

export function sortRecordsNewestFirst(records) {
  return [...records].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function getStudentRecords(records, studentId) {
  return sortRecordsNewestFirst(records.filter((record) => record.studentId === studentId));
}

export function getStudentStats(records, studentId, catalog = null) {
  const resolve = catalog?.resolveTag || resolveTag;
  const own = records.filter((record) => record.studentId === studentId);
  const positiveKeys = new Set();
  let attentionCount = 0;
  let positiveOccurrenceCount = 0;
  let lastRecordAt = null;

  for (const record of own) {
    if (!lastRecordAt || Date.parse(record.createdAt) > Date.parse(lastRecordAt)) {
      lastRecordAt = record.createdAt;
    }
    for (const rawTag of record.tags) {
      const tag = resolve(rawTag);
      if (tag.category === ATTENTION_CATEGORY) {
        attentionCount += 1;
      } else {
        positiveOccurrenceCount += 1;
        positiveKeys.add(tag.key);
      }
    }
  }

  return {
    recordCount: own.length,
    attentionCount,
    positiveOccurrenceCount,
    positiveTagCount: positiveKeys.size,
    lastRecordAt,
  };
}

/**
 * 首页「需要关注」：按留意项出现次数降序；次数相同，最近被留意的孩子排前面。
 */
export function getAttentionRanking(students, records, catalog = null) {
  const resolve = catalog?.resolveTag || resolveTag;
  const byStudent = new Map();
  const studentsById = new Map(students.map((student) => [student.id, student]));

  for (const record of records) {
    const student = studentsById.get(record.studentId);
    if (!student) continue;
    for (const rawTag of record.tags) {
      const tag = resolve(rawTag);
      if (tag.category !== ATTENTION_CATEGORY) continue;
      let item = byStudent.get(student.id);
      if (!item) {
        item = { student, count: 0, tags: new Map(), lastAt: 0 };
        byStudent.set(student.id, item);
      }
      item.count += 1;
      const existing = item.tags.get(tag.label);
      item.tags.set(tag.label, {
        label: tag.label,
        count: (existing?.count || 0) + 1,
        order: tag.order,
      });
      item.lastAt = Math.max(item.lastAt, Date.parse(record.createdAt) || 0);
    }
  }

  return [...byStudent.values()]
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (b.lastAt !== a.lastAt) return b.lastAt - a.lastAt;
      return a.student.order - b.student.order;
    })
    .map((item) => ({
      ...item,
      topTags: [...item.tags.values()]
        .sort((a, b) => b.count - a.count || a.order - b.order)
        .map((tag) => tag.label),
    }));
}

const nameCollator = (() => {
  try {
    return new Intl.Collator('zh-Hans-CN-u-co-pinyin', { numeric: true, sensitivity: 'base' });
  } catch {
    try {
      return new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
    } catch {
      return { compare: (a, b) => String(a).localeCompare(String(b)) };
    }
  }
})();

/** sort: 'order' | 'name' | 'records' */
export function sortStudents(students, records, sort = 'order') {
  const list = [...students];
  if (sort === 'name') {
    list.sort((a, b) => nameCollator.compare(a.name, b.name) || a.order - b.order);
    return list;
  }
  if (sort === 'records') {
    const counts = new Map();
    for (const record of records) counts.set(record.studentId, (counts.get(record.studentId) || 0) + 1);
    list.sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0) || a.order - b.order);
    return list;
  }
  list.sort((a, b) => a.order - b.order);
  return list;
}

/* -------------------------------------------------------------------------- */
/*                                  时间显示                                   */
/* -------------------------------------------------------------------------- */

function pad2(value) {
  return String(value).padStart(2, '0');
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function formatTodayLine(date = new Date()) {
  return `${date.getMonth() + 1}月${date.getDate()}日 · 星期${WEEKDAYS[date.getDay()]}`;
}

export function formatClock(iso) {
  const date = new Date(iso);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function dateKey(iso) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatDayLabel(iso, now = new Date()) {
  const date = new Date(iso);
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
  const week = `周${WEEKDAYS[date.getDay()]}`;
  const md = `${date.getMonth() + 1}月${date.getDate()}日`;
  if (diffDays === 0) return `今天 · ${md} ${week}`;
  if (diffDays === 1) return `昨天 · ${md} ${week}`;
  if (date.getFullYear() === now.getFullYear()) return `${md} · ${week}`;
  return `${date.getFullYear()}年${md} · ${week}`;
}

export function formatRecordTime(iso) {
  return `${formatDayLabel(iso).replace(' · ', ' ')} ${formatClock(iso)}`.replace(' 周', ' 周');
}

export function formatBackupDate(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/* -------------------------------------------------------------------------- */
/*                                状态校验与备份                               */
/* -------------------------------------------------------------------------- */

const TAG_CATEGORY_IDS = new Set(TAG_GROUPS.map((group) => group.id));

function tagLabelKey(category, label) {
  return `${category}::${label.toLocaleLowerCase()}`;
}

/**
 * 校验词库：自带词隐藏列表只接受内置 key；自定义词与归档词条都要求名称在同一分类内唯一。
 */
export function normalizeTagLibrary(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const hiddenBuiltinKeys = [
    ...new Set(
      (Array.isArray(source.hiddenBuiltinKeys) ? source.hiddenBuiltinKeys : []).filter(
        (key) => typeof key === 'string' && TAG_INDEX.has(key),
      ),
    ),
  ];
  const now = new Date().toISOString();
  const usedIds = new Set();
  const usedLabels = new Set([...TAG_INDEX.values()].map((tag) => tagLabelKey(tag.category, tag.label)));

  const normalizeList = (list, archived) => {
    const result = [];
    for (const item of Array.isArray(list) ? list : []) {
      if (!item || typeof item !== 'object') continue;
      const category = String(item.category ?? '');
      if (!TAG_CATEGORY_IDS.has(category)) continue;
      const label = cleanTagText(item.label, TAG_LABEL_MAX_LENGTH);
      if (!label) continue;
      const key = tagLabelKey(category, label);
      if (usedLabels.has(key)) continue;

      let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 80) : '';
      if (!id || usedIds.has(id)) id = newId('ct');
      usedIds.add(id);
      usedLabels.add(key);

      const entry = {
        id,
        category,
        label,
        phrase: category === ATTENTION_CATEGORY ? '' : cleanTagText(item.phrase, TAG_PHRASE_MAX_LENGTH) || label,
        customAdvice: category === ATTENTION_CATEGORY ? cleanTagText(item.customAdvice, TAG_ADVICE_MAX_LENGTH) : '',
        createdAt: dateOr(item.createdAt, now),
      };
      if (archived) entry.archivedAt = dateOr(item.archivedAt, now);
      result.push(entry);
    }
    return result;
  };

  return {
    customTags: normalizeList(source.customTags, false),
    archivedCustomTags: normalizeList(source.archivedCustomTags, true),
    hiddenBuiltinKeys,
  };
}

export function blankState() {
  return {
    version: STATE_VERSION,
    classInfo: { name: '我的班级' },
    isDemo: false,
    students: [],
    records: [],
    commentConfigs: {},
    tagLibrary: { customTags: [], archivedCustomTags: [], hiddenBuiltinKeys: [] },
    settings: {
      theme: 'light',
      includeNotesInComment: false,
      commentDefaults: normalizeCommentOptions(),
    },
  };
}

/**
 * 把本地存储 / 备份文件整理成可靠的内部状态。无法识别时返回 null。
 */
export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw.data && typeof raw.data === 'object' ? raw.data : raw;
  if (!Array.isArray(source.students) || !Array.isArray(source.records)) return null;

  const now = new Date().toISOString();
  const usedStudentIds = new Set();
  const students = [];

  for (const [index, item] of source.students.entries()) {
    if (!item || typeof item !== 'object') continue;
    const name = cleanLine(item.name, 30);
    if (!name) continue;
    let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : newId('s');
    if (usedStudentIds.has(id)) id = newId('s');
    usedStudentIds.add(id);
    students.push({
      id,
      name,
      studentNo: normalizeStudentNo(item.studentNo),
      order: Number.isFinite(Number(item.order)) ? Number(item.order) : index,
      createdAt: dateOr(item.createdAt, now),
    });
  }

  students.sort((a, b) => a.order - b.order);
  students.forEach((student, index) => {
    student.order = index;
  });

  const studentIds = new Set(students.map((student) => student.id));
  const usedRecordIds = new Set();
  const records = [];

  for (const item of source.records) {
    if (!item || typeof item !== 'object') continue;
    if (!studentIds.has(item.studentId)) continue;
    const tags = Array.isArray(item.tags)
      ? item.tags
          .filter((tag) => tag && typeof tag === 'object' && typeof tag.category === 'string' && typeof tag.label === 'string')
          .map((tag) => ({ category: tag.category.trim().slice(0, 30), label: tag.label.trim().slice(0, 30) }))
          .filter((tag) => tag.category && tag.label)
      : [];
    if (!tags.length) continue;
    let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : newId('r');
    if (usedRecordIds.has(id)) id = newId('r');
    usedRecordIds.add(id);
    const createdAt = dateOr(item.createdAt, now);
    records.push({
      id,
      studentId: item.studentId,
      tags,
      note: cleanNote(item.note),
      createdAt,
      updatedAt: dateOr(item.updatedAt, createdAt),
    });
  }

  const className = cleanLine(source.classInfo?.name, 24) || '我的班级';
  const commentConfigs = {};
  if (source.commentConfigs && typeof source.commentConfigs === 'object') {
    for (const [studentId, rawConfig] of Object.entries(source.commentConfigs)) {
      if (!studentIds.has(studentId) || !rawConfig || typeof rawConfig !== 'object') continue;
      const manualText =
        typeof rawConfig.manualText === 'string' ? cleanManualComment(rawConfig.manualText) : '';
      const variantNumber = Number(rawConfig.variant);
      const variant = Number.isFinite(variantNumber) ? Math.max(0, Math.trunc(variantNumber)) : 0;
      const config = {
        variant,
        manualText: manualText || null,
      };
      // 只保存逐人覆盖的样式字段，其余继续跟随设置页的默认样式。
      for (const field of ['tone', 'length', 'salutation']) {
        if (isCommentOptionValue(field, rawConfig[field])) config[field] = rawConfig[field];
      }
      if (manualText) config.manualUpdatedAt = dateOr(rawConfig.manualUpdatedAt, now);
      commentConfigs[studentId] = config;
    }
  }

  const settings = {
    theme: source.settings?.theme === 'dark' ? 'dark' : 'light',
    includeNotesInComment: Boolean(source.settings?.includeNotesInComment),
    commentDefaults: normalizeCommentOptions(source.settings?.commentDefaults),
  };
  const tagLibrary = normalizeTagLibrary(source.tagLibrary);
  return {
    version: STATE_VERSION,
    classInfo: { name: className },
    isDemo: Boolean(source.isDemo),
    students,
    records,
    commentConfigs,
    tagLibrary,
    settings,
  };
}

export function buildBackup(state) {
  return {
    app: 'xiaoman-review',
    version: STATE_VERSION,
    exportedAt: new Date().toISOString(),
    classInfo: state.classInfo,
    isDemo: state.isDemo,
    students: state.students,
    records: state.records,
    commentConfigs: state.commentConfigs || {},
    tagLibrary: state.tagLibrary || normalizeTagLibrary({}),
    settings: state.settings,
  };
}

export function parseBackup(text) {
  let raw;
  try {
    raw = JSON.parse(String(text));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  if (raw.app && raw.app !== 'xiaoman-review') return null;
  return normalizeState(raw);
}

export function loadStoredState(storage = globalThis.localStorage) {
  try {
    const text = storage?.getItem(STORAGE_KEY);
    if (!text) return null;
    return normalizeState(JSON.parse(text));
  } catch {
    return null;
  }
}

export function persistState(state, storage = globalThis.localStorage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
