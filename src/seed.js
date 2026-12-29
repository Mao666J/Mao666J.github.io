import { TAG_INDEX, tagKey } from './tags.js';
import { STATE_VERSION } from './core.js';
import { normalizeCommentOptions } from './comment.js';

const DEMO_STUDENTS = [
  ['s01', '01', '林小满'],
  ['s02', '02', '陈一诺'],
  ['s03', '03', '周子航'],
  ['s04', '04', '苏念安'],
  ['s05', '05', '许嘉禾'],
  ['s06', '06', '沈星野'],
  ['s07', '07', '顾清欢'],
  ['s08', '08', '唐可心'],
  ['s09', '09', '陆知远'],
  ['s10', '10', '宋予安'],
  ['s11', '11', '夏明朗'],
  ['s12', '12', '叶书瑶'],
];

/**
 * 每条：[学生 id, 距现在多少小时, 标签 key 列表, 备注]
 * 时间相对生成时刻，方便示例班级始终呈现「今天 / 昨天」的记录。
 */
const DEMO_RECORDS = [
  ['s01', 1.2, ['learning::积极发言'], ''],
  ['s03', 2.6, ['discipline::认真倾听', 'attention::作业拖延'], '作业本连续两天没有按时交，老师和你一起把任务分成了小步骤。'],
  ['s08', 4.2, ['activity::多才多艺'], '元旦汇演中表演了古筝独奏，从容又自信。'],
  ['s02', 6, ['moral::讲究卫生'], '午饭后主动把卫生角整理得整整齐齐。'],
  ['s06', 8, ['activity::创意满满'], '科技节上展示了自己制作的小风扇，讲起原理头头是道。'],
  ['s09', 23, ['attention::上课走神'], '下午第一节课有些走神，提醒后能很快回到课堂。'],
  ['s03', 25, ['activity::运动出色'], '运动会接力赛中拼尽全力，和伙伴们一起为班级拿下第一名。'],
  ['s05', 28, ['learning::进步明显'], ''],
  ['s01', 30, ['learning::专注认真', 'learning::作业工整'], '数学课上主动分享了自己的解题思路，作业也写得格外工整。'],
  ['s04', 33, ['discipline::安静自习'], ''],
  ['s08', 36, ['personality::温柔细心'], ''],
  ['s10', 46, ['moral::有责任心'], '放学后主动留下来关好多媒体和电灯。'],
  ['s02', 49, ['attention::上课走神'], '听写时容易走神，提醒后能及时跟上。'],
  ['s01', 52, ['moral::乐于助人'], '课间耐心帮同桌讲解了不会的题。'],
  ['s05', 55, ['moral::乐于助人'], '主动帮值日生擦黑板，还顺手摆好了讲台上的书本。'],
  ['s07', 58, ['moral::文明有礼'], ''],
  ['s03', 72, ['activity::团结协作'], ''],
  ['s06', 76, ['learning::主动提问'], '读完课文后提出了一个很有价值的问题。'],
  ['s11', 80, ['personality::乐观向上'], ''],
  ['s02', 84, ['personality::有耐心'], ''],
  ['s05', 96, ['attention::作业拖延'], '周末作业拖到周日晚上才完成，已和家长沟通。'],
  ['s08', 100, ['discipline::认真倾听'], ''],
  ['s04', 105, ['learning::阅读广泛'], ''],
  ['s03', 110, ['attention::上课走神'], '早读时有些走神，提醒后能调整状态。'],
  ['s01', 122, ['learning::阅读广泛'], ''],
  ['s09', 126, ['activity::运动出色'], ''],
  ['s02', 132, ['learning::专注认真'], ''],
  ['s06', 140, ['activity::大胆展示'], ''],
  ['s05', 146, ['attention::书写待提高'], '生字本上的字迹比较潦草，已提醒放慢速度。'],
  ['s07', 152, ['moral::乐于助人'], ''],
  ['s04', 160, ['activity::创意满满'], '手工课上用旧纸盒做出了一个会动的小机器人。'],
  ['s03', 168, ['personality::开朗大方'], ''],
  ['s10', 174, ['discipline::按时到校'], ''],
  ['s01', 180, ['personality::开朗大方'], ''],
  ['s06', 188, ['learning::积极发言'], ''],
  ['s02', 194, ['personality::温柔细心'], ''],
  ['s03', 204, ['attention::容易分心'], '科学课上被窗外的声音吸引，提醒后能回到课堂。'],
  ['s08', 210, ['personality::有耐心'], ''],
  ['s04', 214, ['personality::温柔细心'], ''],
  ['s01', 220, ['discipline::认真倾听'], ''],
  ['s07', 228, ['moral::关心集体'], ''],
  ['s06', 234, ['discipline::安静自习'], ''],
  ['s09', 240, ['moral::团结同学'], ''],
];

function isoHoursAgo(now, hours) {
  return new Date(now - hours * 3600 * 1000).toISOString();
}

function tagRef(key) {
  const tag = TAG_INDEX.get(tagKey(...key.split('::')));
  if (!tag) throw new Error(`Unknown demo tag: ${key}`);
  return { category: tag.category, label: tag.label };
}

/**
 * 首次打开时给老师一个可以立即体验的示例班级。
 * 任何真实导入或手动清空都会替换它。
 */
export function createDemoState(now = Date.now()) {
  const createdAt = isoHoursAgo(now, 24 * 30);
  const students = DEMO_STUDENTS.map(([id, studentNo, name], order) => ({
    id,
    name,
    studentNo,
    order,
    createdAt,
  }));

  const records = DEMO_RECORDS.map(([studentId, hoursAgo, tagKeys, note], index) => {
    const at = isoHoursAgo(now, hoursAgo);
    return {
      id: `demo-r${String(index + 1).padStart(2, '0')}`,
      studentId,
      tags: tagKeys.map(tagRef),
      note,
      createdAt: at,
      updatedAt: at,
    };
  });

  return {
    version: STATE_VERSION,
    classInfo: { name: '三年级（2）班' },
    isDemo: true,
    students,
    records,
    commentConfigs: {},
    tagLibrary: { customTags: [], archivedCustomTags: [], hiddenBuiltinKeys: [] },
    settings: {
      theme: 'light',
      includeNotesInComment: false,
      commentDefaults: normalizeCommentOptions(),
    },
  };
}
