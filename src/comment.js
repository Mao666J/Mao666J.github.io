import {
  ATTENTION_CATEGORY,
  POSITIVE_CATEGORIES,
  resolveTag,
} from './tags.js';

/**
 * 小满评语生成引擎。
 *
 * 评语不落库：每次展示时根据当前的学生记录实时生成，
 * 因此修改标签、备注或设置开关后，评语会自动同步更新。
 *
 * 可通过 options 切换：
 *  - tone: warm（温和鼓励）| objective（客观写实）| concise（简洁）
 *  - length: short（短篇）| medium（中篇）| long（长篇）
 *  - salutation: tongxue（XX 同学）| student（该生）| you（你）| name（直呼其名）
 */

export const COMMENT_TONES = [
  { id: 'warm', label: '温和鼓励', description: '先看见闪光点，用温暖的话提出期待' },
  { id: 'objective', label: '客观写实', description: '就事论事，清楚呈现表现与建议' },
  { id: 'concise', label: '简洁', description: '少修饰、多信息，快速读完' },
];

export const COMMENT_LENGTHS = [
  { id: 'short', label: '短篇', description: '提炼最突出的几处表现' },
  { id: 'medium', label: '中篇', description: '兼顾各个方面的表现' },
  { id: 'long', label: '长篇', description: '更完整地展开长处、事例与建议' },
];

export const COMMENT_SALUTATIONS = [
  { id: 'tongxue', label: 'XX 同学', description: '写「林小满同学」' },
  { id: 'student', label: '该生', description: '第三人称，适合正式评语' },
  { id: 'you', label: '你', description: '直接用第二人称对话' },
  { id: 'name', label: '直呼其名', description: '直接写学生的名字' },
];

export const DEFAULT_COMMENT_OPTIONS = Object.freeze({
  tone: 'warm',
  length: 'medium',
  salutation: 'tongxue',
});

const TONE_IDS = new Set(COMMENT_TONES.map((item) => item.id));
const LENGTH_IDS = new Set(COMMENT_LENGTHS.map((item) => item.id));
const SALUTATION_IDS = new Set(COMMENT_SALUTATIONS.map((item) => item.id));

/** 把外部传入或旧版本备份里的评语设置整理成合法值。 */
export function normalizeCommentOptions(options = {}) {
  const source = options && typeof options === 'object' ? options : {};
  return {
    tone: TONE_IDS.has(source.tone) ? source.tone : DEFAULT_COMMENT_OPTIONS.tone,
    length: LENGTH_IDS.has(source.length) ? source.length : DEFAULT_COMMENT_OPTIONS.length,
    salutation: SALUTATION_IDS.has(source.salutation) ? source.salutation : DEFAULT_COMMENT_OPTIONS.salutation,
  };
}

export function isCommentOptionValue(field, value) {
  if (field === 'tone') return TONE_IDS.has(value);
  if (field === 'length') return LENGTH_IDS.has(value);
  if (field === 'salutation') return SALUTATION_IDS.has(value);
  return false;
}

/**
 * 评语字数：按 Unicode 字符计数，不计空格和换行（标点计入）。
 * 手动编辑时也用同一口径，保证实时统计不跳动。
 */
export function countCommentChars(value) {
  return Array.from(String(value ?? '').replace(/\s+/g, '')).length;
}

const LENGTH_CONFIG = {
  short: { maxTags: 2, maxPerCategory: 1, maxAttention: 1, maxNotes: 1 },
  medium: { maxTags: 5, maxPerCategory: 2, maxAttention: 2, maxNotes: 2 },
  long: { maxTags: 8, maxPerCategory: 3, maxAttention: 2, maxNotes: 3 },
};

// 不同语气对篇幅的收束略有不同，保证短 / 中 / 长的层次清楚。
const TONE_LENGTH_OVERRIDES = {
  objective: {
    medium: { maxTags: 4 },
  },
  concise: {
    short: { maxTags: 2, maxNotes: 1 },
    medium: { maxTags: 4, maxNotes: 1 },
    long: { maxTags: 7, maxNotes: 2 },
  },
};

const MAX_NOTE_LENGTH = 90;

/* -------------------------------------------------------------------------- */
/*                                  称呼配置                                  */
/* -------------------------------------------------------------------------- */

const WARM_OPENINGS = {
  tongxue: [
    (name) => `${name}同学，回头看看这段日子，你已经悄悄积攒了许多闪光的瞬间。`,
    (name) => `${name}同学，成长藏在每一天的小小坚持里，而你正在一点点成为更好的自己。`,
    (name) => `${name}同学，老师很高兴能陪你走过这段充实又温暖的日子。`,
  ],
  student: [
    () => `该生在这段时间里积累了不少值得肯定的表现。`,
    () => `从日常表现来看，该生正以稳定的步伐不断成长。`,
    () => `这段时间，该生认真对待学习与生活，留下了许多值得记录的瞬间。`,
  ],
  you: [
    () => `回头看看这段日子，你已经悄悄积攒了许多闪光的瞬间。`,
    () => `成长藏在每一天的小小坚持里，而你正在一点点成为更好的自己。`,
    () => `老师很高兴能陪你走过这段充实又温暖的日子。`,
  ],
  name: [
    (name) => `${name}，回头看看这段日子，你已经悄悄积攒了许多闪光的瞬间。`,
    (name) => `${name}，成长藏在每一天的小小坚持里，而你正在一点点成为更好的自己。`,
    (name) => `${name}，老师很高兴能陪你走过这段充实又温暖的日子。`,
  ],
};

const WARM_SHORT_OPENINGS = {
  tongxue: [
    (name) => `${name}同学，这段时间你留下了不少闪光的表现。`,
    (name) => `${name}同学，你的认真与善意都被老师看在眼里。`,
  ],
  student: [
    () => `这段时间，该生留下了不少值得肯定的表现。`,
    () => `从日常表现看，该生有许多值得记录的小进步。`,
  ],
  you: [
    () => `这段时间，你留下了不少闪光的表现。`,
    () => `你的认真与善意，老师都看在眼里。`,
  ],
  name: [
    (name) => `${name}，这段时间你留下了不少闪光的表现。`,
    (name) => `${name}，你的认真与善意都被老师看在眼里。`,
  ],
};

const WARM_CATEGORY_SHORT = {
  learning: (subject, tags) => `学习上，${subject}${tags}。`,
  moral: (subject, tags) => `在班级里，${subject}${tags}。`,
  discipline: (subject, tags) => `日常中，${subject}${tags}。`,
  activity: (subject, tags) => `活动中，${subject}${tags}。`,
  personality: (subject, tags) => `性格上，${subject}${tags}。`,
};

const WARM_CATEGORY = {
  learning: [
    (subject, tags) => `在学习上，${subject}${tags}，这份认真与投入让老师很欣喜。`,
    (subject, tags) => `学习中的${subject}，${tags}，一步一个脚印地积攒着成长的力量。`,
  ],
  moral: [
    (subject, tags) => `在班级里，${subject}${tags}，像一缕温暖的阳光，照亮了身边的小伙伴。`,
    (subject, tags) => `在集体生活中，${subject}${tags}，给身边的小伙伴带来了许多温暖。`,
  ],
  discipline: [
    (subject, tags) => `在日常中，${subject}${tags}，展现出了良好的习惯和自律。`,
    (subject, tags) => `${subject}${tags}，把点点滴滴的小事都做得井井有条。`,
  ],
  activity: [
    (subject, tags) => `在各项活动中，${subject}${tags}，勇敢地展示了自己的风采。`,
    (subject, tags) => `活动中的${subject}，${tags}，总能看到投入又闪亮的身影。`,
  ],
  personality: [
    (subject, tags) => `${subject}${tags}，像一颗小太阳，温暖又明亮。`,
    (subject, tags) => `生活中的${subject}，${tags}，让人忍不住想靠近。`,
  ],
};

const WARM_BRIDGES = [
  '这些看似平常的小事，都是成长路上珍贵的足迹。',
  '每一份认真与善意，都在悄悄汇成更好的自己。',
];

const WARM_LONG_EXTRAS = [
  (subject) => `把这份认真与善意一直带在身边，${subject === '你' ? '你' : '该生'}会遇见更多惊喜。`,
  (subject) => `老师相信，这些小小的光芒会陪伴${subject === '你' ? '你' : '该生'}走得更远。`,
];

const WARM_ATTENTION = [
  (subject, phrase) =>
    subject === '你' ? `老师也想轻轻提醒你：${phrase}。` : `老师也想轻轻提醒${subject}：${phrase}。`,
  (subject, phrase) => `老师还有一个小期待：${phrase}。`,
  (subject, phrase) => `成长路上，老师想给${subject === '你' ? '你' : '该生'}一个小建议：${phrase}。`,
];

const WARM_CLOSINGS = {
  second: [
    '慢慢来，老师会一直陪着你，为你加油！',
    '愿你带着这份认真与热爱，继续闪闪发光！',
    '相信一点一点的坚持，会带你遇见更好的自己。',
    '老师期待看到你更多的精彩，也愿你快乐成长！',
  ],
  third: [
    '期待该生继续保持，稳步前行。',
    '相信持续的坚持会带来更多成长与收获。',
    '愿该生在今后的学习生活中继续闪闪发光。',
    '期待看到该生更多的精彩表现。',
  ],
};

const WARM_SHORT_CLOSINGS = {
  second: ['继续加油，老师为你喝彩！', '愿你继续快乐成长！', '老师相信你会越来越棒！'],
  third: ['期待该生继续进步。', '望该生继续保持。', '相信该生会越来越好。'],
};

const OBJECTIVE_OPENINGS = [
  (subject) => `根据本阶段的日常观察，${subject}在学习与班级生活中的表现可以概括如下。`,
  (subject) => `结合这段时间的课堂与日常观察，${subject}的表现主要体现在以下几个方面。`,
  (subject) => `本阶段，${subject}在学习与班级生活中呈现出以下几个方面的特点。`,
];

const OBJECTIVE_SHORT_OPENING = (subject) => `根据本阶段的日常观察，${subject}的表现可以概括如下。`;

const OBJECTIVE_AREAS = {
  learning: '学习',
  moral: '品德与集体生活',
  discipline: '纪律与日常习惯',
  activity: '活动',
  personality: '性格',
};

const OBJECTIVE_SUMMARY_OK = [
  (subject) => `总体来看，${subject}的表现较为平稳，值得肯定。`,
  (subject) => `整体而言，${subject}的表现稳定，展现了良好的成长状态。`,
];

const OBJECTIVE_SUMMARY_ISSUE = [
  (subject) => `总体来看，${subject}的表现有值得肯定之处，也有需要继续改进的地方。`,
  (subject) => `整体而言，${subject}既有值得肯定的表现，也有需要继续努力的方面。`,
];

const OBJECTIVE_CLOSINGS = [
  '希望继续努力，取得更稳定的进步。',
  '期待在后续的学习生活中看到更多进步。',
  '望继续保持优点，逐步改进不足。',
  '相信持续的努力会带来更多收获。',
];

const OBJECTIVE_LONG_CLOSINGS = [
  '下一阶段可在保持现有优点的基础上，继续巩固并逐步提升。希望继续保持，取得更扎实的进步。',
  '希望继续保持优点，针对需要改进的方面持续练习，不断进步。期待后续看到更稳定的表现。',
  '望在后续的学习生活中稳扎稳打，取得更扎实的成长。相信持续的努力会带来更多收获。',
];

const CONCISE_PREFIX = {
  tongxue: (name) => `${name}同学：`,
  student: () => '该生',
  you: () => '你',
  name: (name) => `${name}：`,
};

const CONCISE_PLAIN_PREFIX = {
  tongxue: (name) => `${name}同学`,
  student: () => '该生',
  you: () => '你',
  name: (name) => name,
};

const CONCISE_DOMAIN_SETS = [
  { learning: '学习上', moral: '班级里', discipline: '日常中', activity: '活动中', personality: '为人' },
  { learning: '学习方面', moral: '品德方面', discipline: '纪律方面', activity: '活动方面', personality: '性格方面' },
];

const CONCISE_CLOSINGS = {
  short: ['继续加油。', '期待进步。', '望继续努力。'],
  medium: ['保持优点，继续努力。', '继续保持，争取更大的进步。', '稳扎稳打，继续向前。'],
  long: [
    '保持优点，在后续的学习生活中不断进步。',
    '继续认真投入，期待看到更多精彩的表现。',
    '望继续保持，在点滴积累中遇见更好的自己。',
  ],
};

/* -------------------------------------------------------------------------- */
/*                                  空记录评语                                */
/* -------------------------------------------------------------------------- */

function emptyComment({ name, tone, salutation, variantIndex }) {
  if (tone === 'objective') {
    const subject =
      salutation === 'student'
        ? '该生'
        : salutation === 'you'
          ? '你'
          : salutation === 'name'
            ? name
            : `${name}同学`;
    return salutation === 'you'
      ? '目前暂无你的表现记录，建议结合后续的课堂与日常观察继续了解。'
      : `目前暂无${subject}的表现记录，建议结合后续的课堂与日常观察继续了解。`;
  }

  if (tone === 'concise') {
    return `${CONCISE_PLAIN_PREFIX[salutation](name)}暂无记录。`;
  }

  const secondPersonTexts = [
    `老师还在慢慢发现你的闪光点。课堂上的一次举手、作业里的一份认真、和同学相处时的一份善意，都值得被看见。期待接下来的日子里，我们一起写下属于你的成长故事。`,
    `你就像一本还没翻开的成长小书，老师很期待读到更多精彩。大胆地举手发言、认真地完成每一件小事，相信你会遇见越来越棒的自己。`,
  ];

  if (salutation === 'student') {
    return [
      '该生目前留下的观察记录还不多，老师期待在接下来的日子里，发现该生更多闪光的一面。',
      '该生就像一本还没翻开的成长小书，期待在今后的学习生活中读到更多精彩。大胆展示自己、认真做好每件小事，相信会遇见越来越好的自己。',
    ][variantIndex % 2];
  }
  if (salutation === 'you') return secondPersonTexts[variantIndex % 2];
  return `${salutation === 'name' ? name : `${name}同学`}，${secondPersonTexts[variantIndex % 2]}`;
}

/* -------------------------------------------------------------------------- */
/*                                  统计与排序                                */
/* -------------------------------------------------------------------------- */

function hashString(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function collectTagStats(records, resolve) {
  const stats = new Map();
  let order = 0;
  for (const record of records) {
    const at = Date.parse(record.createdAt) || 0;
    for (const rawTag of record.tags || []) {
      const tag = resolve(rawTag);
      let item = stats.get(tag.key);
      if (!item) {
        item = { tag, count: 0, lastAt: 0, firstSeen: order++ };
        stats.set(tag.key, item);
      }
      item.count += 1;
      item.lastAt = Math.max(item.lastAt, at);
    }
  }
  return [...stats.values()];
}

function pickPositiveStats(stats, { maxTags, maxPerCategory }) {
  const candidates = stats
    .filter((item) => item.tag.category !== ATTENTION_CATEGORY)
    .sort((a, b) => b.count - a.count || a.tag.order - b.tag.order);

  const presentCategories = new Set(candidates.map((item) => item.tag.category));
  const effectiveMaxPerCategory = presentCategories.size <= 1 ? Math.max(maxPerCategory, 3) : maxPerCategory;
  const selected = new Map();
  const perCategory = new Map();

  const take = (item) => {
    selected.set(item.tag.key, item);
    perCategory.set(item.tag.category, (perCategory.get(item.tag.category) || 0) + 1);
  };

  // 先按出现次数选出每个分类的“代表词”，让短篇也能保留最突出的长处。
  const leaders = POSITIVE_CATEGORIES.map((category) => candidates.find((item) => item.tag.category === category))
    .filter(Boolean)
    .sort((a, b) => b.count - a.count || a.tag.order - b.tag.order);

  for (const item of leaders) {
    if (selected.size >= maxTags) break;
    take(item);
  }

  for (const item of candidates) {
    if (selected.size >= maxTags) break;
    if (selected.has(item.tag.key)) continue;
    if ((perCategory.get(item.tag.category) || 0) >= effectiveMaxPerCategory) continue;
    take(item);
  }

  const byCategory = new Map();
  for (const item of selected.values()) {
    if (!byCategory.has(item.tag.category)) byCategory.set(item.tag.category, []);
    byCategory.get(item.tag.category).push(item);
  }
  for (const list of byCategory.values()) {
    list.sort((a, b) => b.count - a.count || a.tag.order - b.tag.order);
  }
  const categoryOrder = POSITIVE_CATEGORIES.filter((category) => byCategory.has(category));
  return { byCategory, categoryOrder };
}

function cleanNoteForSentence(note) {
  const text = String(note || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[。！？!?；;，,、\s]+$/g, '');
  if (!text) return '';
  if (text.length <= MAX_NOTE_LENGTH) return text;
  return `${text.slice(0, MAX_NOTE_LENGTH).trimEnd()}…`;
}

function pickNotes(records, limit) {
  const newestFirst = [...records].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const notes = [];
  const seen = new Set();
  for (const record of newestFirst) {
    const cleaned = cleanNoteForSentence(record.note);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    notes.push(cleaned);
    if (notes.length >= limit) break;
  }
  return notes;
}

function joinChinese(list) {
  return list.filter(Boolean).join('、');
}

function attentionTopic(tag) {
  return tag.topic || (tag.label.endsWith('时') ? tag.label : `${tag.label}的时候`);
}

function attentionSuggestion(tag) {
  return tag.suggestion || '试着找到适合自己的方法，慢慢改进';
}

function shortTopic(tag) {
  return attentionTopic(tag).replace(/的时候$/, '时').replace(/^遇到(.+)时$/, '$1时');
}

function normalizeAdviceText(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[。！？!?；;]+$/g, '')
    .trim();
}

/** 留意项在评语里的完整说法：自定义留意项优先使用老师写的“评语说法”。 */
function attentionClause(tag) {
  const custom = normalizeAdviceText(tag.customAdvice);
  if (custom) return custom;
  return `${attentionTopic(tag)}，${attentionSuggestion(tag)}`;
}

/** 简洁语气里的留意项说法，同样优先使用自定义评语说法。 */
function conciseAttentionClause(tag) {
  const custom = normalizeAdviceText(tag.customAdvice);
  if (custom) return custom;
  return `${shortTopic(tag)}，${attentionSuggestion(tag)}`;
}

/** 第三人称语气（该生 / 客观写实等）里，把备注中的第二人称改成对应称呼，避免人称跳脱。 */
function adaptNoteToThirdPerson(note, subject) {
  return note.replace(/你们/g, '大家').replace(/你/g, subject);
}

/* -------------------------------------------------------------------------- */
/*                                  评语入口                                  */
/* -------------------------------------------------------------------------- */

/**
 * 生成一段学生评语。
 *
 * @param {object} options
 * @param {{id:string, name:string}} options.student
 * @param {Array<object>} options.records 该学生的全部记录
 * @param {{includeNotesInComment?: boolean}} [options.settings]
 * @param {number} [options.variant] 点击「换个写法」时递增
 * @param {{tone?:string, length?:string, salutation?:string}} [options.options] 评语样式
 * @param {{resolveTag:(tag:{category:string,label:string})=>object}} [options.catalog] 动态词库目录
 * @returns {string}
 */
export function generateComment({ student, records, settings = {}, variant = 0, options = {}, catalog = null }) {
  const name = String(student?.name || '同学').trim() || '同学';
  const ownRecords = Array.isArray(records) ? records : [];
  const resolve = catalog?.resolveTag || resolveTag;
  const style = normalizeCommentOptions(options);
  const { tone, length, salutation } = style;
  const lengthConfig = {
    ...LENGTH_CONFIG[length],
    ...(TONE_LENGTH_OVERRIDES[tone]?.[length] || {}),
  };
  const base = (hashString(student?.id || name) + hashString(name)) % 3;
  const cycle = Math.max(0, Math.trunc(Number(variant) || 0));
  const variantIndex = (base + cycle) % 3;

  if (!ownRecords.length) {
    return emptyComment({ name, tone, salutation, variantIndex });
  }

  const tagStats = collectTagStats(ownRecords, resolve);
  const { byCategory, categoryOrder } = pickPositiveStats(tagStats, lengthConfig);
  const usesSecondPerson = tone === 'warm' ? salutation !== 'student' : salutation === 'you';
  const noteSubject =
    salutation === 'student'
      ? '该生'
      : salutation === 'you'
        ? '你'
        : salutation === 'name'
          ? name
          : `${name}同学`;
  let notes = settings.includeNotesInComment ? pickNotes(ownRecords, lengthConfig.maxNotes) : [];
  if (!usesSecondPerson && notes.length) {
    notes = [...new Set(notes.map((note) => adaptNoteToThirdPerson(note, noteSubject)))];
  }
  const attentionItems = tagStats
    .filter((item) => item.tag.category === ATTENTION_CATEGORY)
    .sort((a, b) => b.count - a.count || a.tag.order - b.tag.order)
    .slice(0, lengthConfig.maxAttention);

  const tagsOf = (category) => joinChinese((byCategory.get(category) || []).map((item) => item.tag.phrase || item.tag.label));

  if (tone === 'warm') {
    const subject = salutation === 'student' ? '该生' : '你';
    const openingSet = length === 'short' ? WARM_SHORT_OPENINGS[salutation] : WARM_OPENINGS[salutation];
    const parts = [openingSet[variantIndex % openingSet.length](name)];
    const sentenceVariant = variantIndex % 2;

    if (length === 'short') {
      for (const category of categoryOrder) {
        parts.push(WARM_CATEGORY_SHORT[category](subject, tagsOf(category)));
      }
    } else {
      for (const category of categoryOrder) {
        parts.push(WARM_CATEGORY[category][sentenceVariant](subject, tagsOf(category)));
      }
    }

    if (length === 'long' && categoryOrder.length) {
      parts.push(WARM_BRIDGES[variantIndex % WARM_BRIDGES.length]);
    }

    if (notes.length) {
      parts.push(NOTE_LINES_WARM[variantIndex % NOTE_LINES_WARM.length](notes.join('；')));
    }

    if (attentionItems.length) {
      const phrase = attentionItems.map((item) => attentionClause(item.tag)).join('；');
      parts.push(WARM_ATTENTION[variantIndex % WARM_ATTENTION.length](subject, phrase));
    }

    if (length === 'long' && categoryOrder.length) {
      parts.push(WARM_LONG_EXTRAS[variantIndex % WARM_LONG_EXTRAS.length](subject));
    }

    const closingSet =
      length === 'short' ? WARM_SHORT_CLOSINGS[subject === '你' ? 'second' : 'third'] : WARM_CLOSINGS[subject === '你' ? 'second' : 'third'];
    parts.push(closingSet[variantIndex % closingSet.length]);
    return parts.join('');
  }

  if (tone === 'objective') {
    const subject =
      salutation === 'tongxue'
        ? `${name}同学`
        : salutation === 'student'
          ? '该生'
          : salutation === 'you'
            ? '你'
            : name;
    const parts = [length === 'short' ? OBJECTIVE_SHORT_OPENING(subject) : OBJECTIVE_OPENINGS[variantIndex](subject)];
    const pattern = variantIndex % 2;

    for (const category of categoryOrder) {
      const area = OBJECTIVE_AREAS[category];
      const tags = tagsOf(category);
      parts.push(
        pattern === 0 ? `在${area}方面，${subject}${tags}。` : `${area}方面，${subject}的表现包括${tags}。`,
      );
    }

    if (notes.length) {
      parts.push(`具体事例：${notes.join('；')}。`);
    }

    if (length !== 'short' && categoryOrder.length) {
      const templates = attentionItems.length ? OBJECTIVE_SUMMARY_ISSUE : OBJECTIVE_SUMMARY_OK;
      parts.push(templates[variantIndex % templates.length](subject));
    }

    if (attentionItems.length) {
      const phrase = attentionItems.map((item) => attentionClause(item.tag)).join('；');
      parts.push(`建议${subject}在以下方面继续改进：${phrase}。`);
    }

    const closingSet = length === 'long' ? OBJECTIVE_LONG_CLOSINGS : OBJECTIVE_CLOSINGS;
    parts.push(closingSet[variantIndex % closingSet.length]);
    return parts.join('');
  }

  // 简洁语气：保留具体表现与建议，去掉修饰性开头和过渡。
  const prefix = CONCISE_PREFIX[salutation](name);
  const plainPrefix = CONCISE_PLAIN_PREFIX[salutation](name);
  const conciseAttention = attentionItems.length
    ? attentionItems.map((item) => conciseAttentionClause(item.tag)).join('；')
    : '';
  const closingSet = CONCISE_CLOSINGS[length];
  const closing = closingSet[variantIndex % closingSet.length];

  if (!categoryOrder.length) {
    if (!attentionItems.length) return `${plainPrefix}暂无记录。`;
    const parts = [`${plainPrefix}需留意以下方面：${conciseAttention}。`];
    if (notes.length) parts.push(`事例：${notes.join('；')}。`);
    parts.push(closing);
    return parts.join('');
  }

  const domains = CONCISE_DOMAIN_SETS[variantIndex % CONCISE_DOMAIN_SETS.length];
  const body = categoryOrder.map((category) => `${domains[category]}${tagsOf(category)}`).join('；');
  const parts = [`${prefix}${body}。`];
  if (notes.length) parts.push(`事例：${notes.join('；')}。`);
  if (conciseAttention) parts.push(`提醒：${conciseAttention}。`);
  parts.push(closing);
  return parts.join('');
}

const NOTE_LINES_WARM = [
  (notes) => `老师还记得，${notes}。这些看似平常的小事，都是成长路上珍贵的印记。`,
  (notes) => `老师也记得，${notes}。那一刻的认真与用心，让老师印象格外深刻。`,
  (notes) => `还记得，${notes}。这些点滴，老师都看在眼里、记在心里。`,
];
