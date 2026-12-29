/**
 * 小满评语的标签体系。
 *
 * label      —— 界面上展示的词条
 * phrase     —— 写进评语时使用的自然表达
 * suggestion —— 「需要留意」类词条对应的温和建议
 */
export const TAG_GROUPS = [
  {
    id: 'learning',
    name: '学习',
    icon: 'i-book',
    summary: '课堂与学习习惯',
    tags: [
      { label: '积极发言', phrase: '积极发言' },
      { label: '专注认真', phrase: '专注认真' },
      { label: '早读认真', phrase: '早读时认真投入' },
      { label: '作业工整', phrase: '作业工整' },
      { label: '主动提问', phrase: '主动提问' },
      { label: '进步明显', phrase: '进步明显' },
      { label: '阅读广泛', phrase: '阅读广泛' },
    ],
  },
  {
    id: 'moral',
    name: '品德',
    icon: 'i-heart',
    summary: '待人接物与责任心',
    tags: [
      { label: '乐于助人', phrase: '乐于助人' },
      { label: '文明有礼', phrase: '文明有礼' },
      { label: '诚实守信', phrase: '诚实守信' },
      { label: '有责任心', phrase: '有责任心' },
      { label: '关心集体', phrase: '关心集体' },
      { label: '团结同学', phrase: '团结同学' },
      { label: '讲究卫生', phrase: '讲究卫生' },
      { label: '热爱劳动', phrase: '热爱劳动' },
    ],
  },
  {
    id: 'discipline',
    name: '纪律',
    icon: 'i-flag',
    summary: '规则意识与日常习惯',
    tags: [
      { label: '遵守纪律', phrase: '遵守纪律' },
      { label: '认真倾听', phrase: '认真倾听' },
      { label: '排队整齐', phrase: '排队整齐' },
      { label: '按时到校', phrase: '按时到校' },
      { label: '整理有序', phrase: '整理有序' },
      { label: '安静自习', phrase: '自习时安静专注' },
    ],
  },
  {
    id: 'activity',
    name: '活动',
    icon: 'i-star',
    summary: '集体活动与体艺表现',
    tags: [
      { label: '积极参与', phrase: '积极参与' },
      { label: '团结协作', phrase: '团结协作' },
      { label: '运动出色', phrase: '运动出色' },
      { label: '大胆展示', phrase: '大胆展示' },
      { label: '多才多艺', phrase: '多才多艺' },
      { label: '创意满满', phrase: '创意满满' },
    ],
  },
  {
    id: 'personality',
    name: '性格',
    icon: 'i-sun',
    summary: '性格特质与内在力量',
    tags: [
      { label: '开朗大方', phrase: '开朗大方' },
      { label: '温柔细心', phrase: '温柔细心' },
      { label: '乐观向上', phrase: '乐观向上' },
      { label: '勇敢自信', phrase: '勇敢自信' },
      { label: '有耐心', phrase: '有耐心' },
      { label: '有想法', phrase: '有想法' },
    ],
  },
  {
    id: 'attention',
    name: '需要留意',
    icon: 'i-bell',
    summary: '值得多看一眼的小信号',
    tags: [
      { label: '上课走神', topic: '上课走神的时候', suggestion: '试着提醒自己跟着老师的思路走' },
      { label: '作业拖延', topic: '作业拖延的时候', suggestion: '可以先定一个小目标，按时完成' },
      { label: '容易分心', topic: '容易分心的时候', suggestion: '试着把容易分散注意力的东西放远一点' },
      { label: '情绪波动', topic: '情绪波动的时候', suggestion: '试着把开心和不开心的感受说出来' },
      { label: '同伴冲突', topic: '遇到同伴冲突的时候', suggestion: '先听一听对方的想法，再表达自己的需要' },
      { label: '需要鼓励', topic: '需要鼓励的时候', suggestion: '记得多给自己一点勇气，大胆尝试' },
      { label: '书写待提高', topic: '书写有待提高的时候', suggestion: '试着放慢速度，把每一笔写端正' },
      { label: '经常迟到', topic: '经常迟到的时候', suggestion: '试着每天早睡一点、早起一点，按时到校' },
    ],
  },
];

/** @type {Map<string, {label:string, phrase?:string, suggestion?:string, key:string, category:string, categoryName:string, icon:string, order:number}>} */
export const TAG_INDEX = new Map();
/** @type {Map<string, typeof TAG_GROUPS[number]>} */
export const CATEGORY_MAP = new Map();

let order = 0;
for (const group of TAG_GROUPS) {
  CATEGORY_MAP.set(group.id, group);
  for (const tag of group.tags) {
    const entry = {
      ...tag,
      phrase: tag.phrase || tag.label,
      key: `${group.id}::${tag.label}`,
      category: group.id,
      categoryName: group.name,
      icon: group.icon,
      order: order++,
    };
    TAG_INDEX.set(entry.key, entry);
    // 让界面直接遍历 TAG_GROUPS[].tags 时也能拿到 key、order 等信息。
    Object.assign(tag, entry);
  }
}

export const ATTENTION_CATEGORY = 'attention';
export const POSITIVE_CATEGORIES = ['learning', 'moral', 'discipline', 'activity', 'personality'];

export function tagKey(category, label) {
  return `${category}::${label}`;
}

export function getTagByKey(key) {
  return TAG_INDEX.get(key) || null;
}

export function getTag(category, label) {
  return TAG_INDEX.get(tagKey(category, label)) || null;
}

/** 把记录里的 {category,label} 转成标签索引条目；未知标签也能安全显示。 */
export function resolveTag(tag) {
  const known = TAG_INDEX.get(tagKey(tag.category, tag.label));
  if (known) return known;
  return {
    label: tag.label,
    phrase: tag.label,
    key: tagKey(tag.category, tag.label),
    category: tag.category,
    categoryName: CATEGORY_MAP.get(tag.category)?.name || '其他',
    icon: 'i-star',
    order: 9999,
  };
}

export function isAttentionTag(tag) {
  return tag.category === ATTENTION_CATEGORY;
}

/* -------------------------------------------------------------------------- */
/*                              动态词库（自带 + 自定义）                       */
/* -------------------------------------------------------------------------- */

const CATEGORY_IDS = new Set(TAG_GROUPS.map((group) => group.id));
const BUILTIN_KEYS = new Set(TAG_INDEX.keys());
const MAX_TAG_LABEL_LENGTH = 24;
const MAX_TAG_PHRASE_LENGTH = 60;
const MAX_TAG_ADVICE_LENGTH = 180;

export function createEmptyTagLibrary() {
  return { customTags: [], archivedCustomTags: [], hiddenBuiltinKeys: [] };
}

function styledValue(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[。！？!?；;，,、]+$/g, '')
    .trim();
}

function labelKey(category, label) {
  return `${category}::${String(label).trim().toLocaleLowerCase()}`;
}

/**
 * 把状态里的词库整理成可用的目录。
 *
 * - 自带词：始终保留在目录里，hidden=true 时只从选词面板隐藏。
 * - 自定义词：hidden=false，出现在词库与选词面板。
 * - 已删除的自定义词：进入归档，hidden=true，不出现在选词面板，
 *   但历史记录仍可通过 category + label 找到原来的评语写法。
 */
export function createTagCatalog(library = {}) {
  const source = library && typeof library === 'object' ? library : {};
  const hiddenBuiltin = new Set(
    (Array.isArray(source.hiddenBuiltinKeys) ? source.hiddenBuiltinKeys : []).filter((key) => BUILTIN_KEYS.has(key)),
  );
  const activeCustom = Array.isArray(source.customTags) ? source.customTags : [];
  const archivedCustom = Array.isArray(source.archivedCustomTags) ? source.archivedCustomTags : [];

  const groups = TAG_GROUPS.map((group) => ({ ...group, tags: [] }));
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const tagIndex = new Map();
  const labelIndex = new Map();
  const usedIds = new Set();
  const usedLabels = new Set();

  // 1) 自带词
  for (const group of TAG_GROUPS) {
    const target = groupById.get(group.id);
    for (const staticTag of group.tags) {
      const entry = {
        ...staticTag,
        builtin: true,
        hidden: hiddenBuiltin.has(staticTag.key),
        archived: false,
        customAdvice: '',
      };
      tagIndex.set(entry.key, entry);
      labelIndex.set(labelKey(entry.category, entry.label), entry);
      usedLabels.add(labelKey(entry.category, entry.label));
      target.tags.push(entry);
    }
  }

  // 2) 自定义词与归档自定义词
  let fallbackId = 0;
  const addCustomEntries = (entries, archived) => {
    for (const raw of entries) {
      if (!raw || typeof raw !== 'object') continue;
      const category = String(raw.category ?? '');
      if (!CATEGORY_IDS.has(category)) continue;
      const label = String(raw.label ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LABEL_LENGTH);
      if (!label) continue;
      const keyLabel = labelKey(category, label);
      if (usedLabels.has(keyLabel)) continue;

      let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
      if (!id || usedIds.has(id)) {
        do {
          fallbackId += 1;
          id = `ct_legacy_${fallbackId}`;
        } while (usedIds.has(id));
      }

      const group = groupById.get(category);
      const groupIndex = TAG_GROUPS.findIndex((item) => item.id === category);
      const phrase = styledValue(raw.phrase).slice(0, MAX_TAG_PHRASE_LENGTH) || label;
      const customAdvice =
        category === ATTENTION_CATEGORY
          ? styledValue(raw.customAdvice).slice(0, MAX_TAG_ADVICE_LENGTH)
          : '';
      const entry = {
        id,
        key: `custom::${id}`,
        category,
        categoryName: group.name,
        icon: group.icon,
        label,
        phrase,
        customAdvice,
        topic: undefined,
        suggestion: undefined,
        order: groupIndex * 100 + 50 + group.tags.filter((tag) => !tag.builtin).length,
        builtin: false,
        hidden: archived,
        archived,
      };
      usedIds.add(id);
      usedLabels.add(keyLabel);
      tagIndex.set(entry.key, entry);
      labelIndex.set(keyLabel, entry);
      group.tags.push(entry);
    }
  };

  addCustomEntries(activeCustom, false);
  addCustomEntries(archivedCustom, true);

  const visibleTagKeys = new Set([...tagIndex.values()].filter((tag) => !tag.hidden).map((tag) => tag.key));

  function resolveTag(rawTag) {
    if (rawTag && typeof rawTag === 'object') {
      const category = String(rawTag.category ?? '');
      const label = String(rawTag.label ?? '').trim();
      const found = labelIndex.get(labelKey(category, label));
      if (found) return found;
      const group = groupById.get(category);
      return {
        key: `legacy::${category}::${label}`,
        label: label || '未命名词条',
        phrase: label || '未命名词条',
        customAdvice: '',
        topic: undefined,
        suggestion: undefined,
        category,
        categoryName: group?.name || '其他',
        icon: group?.icon || 'i-star',
        order: 9000,
        builtin: false,
        hidden: false,
        archived: false,
        missing: true,
      };
    }
    return {
      key: 'legacy::unknown',
      label: '未命名词条',
      phrase: '未命名词条',
      customAdvice: '',
      topic: undefined,
      suggestion: undefined,
      category: 'unknown',
      categoryName: '其他',
      icon: 'i-star',
      order: 9000,
      builtin: false,
      hidden: false,
      archived: false,
      missing: true,
    };
  }

  return {
    groups,
    groupById,
    tagIndex,
    labelIndex,
    visibleTagKeys,
    resolveTag,
    getTagByKey: (key) => tagIndex.get(key) || null,
  };
}
