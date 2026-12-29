/**
 * 全班评语导出的纯函数：复制文本、TXT、CSV。
 * 行数据结构：{ studentNo, name, comment, charCount }
 */

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function formatExportTime(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function normalizedComment(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .trim();
}

/** 带学号的学生标题，一行一个；复制与 TXT 共用。 */
export function commentHeading(row) {
  const no = String(row?.studentNo ?? '').trim();
  const name = String(row?.name ?? '').trim();
  return no ? `${no} ${name}` : name;
}

/** 一键复制与 TXT 正文：按名单顺序输出「学号 姓名 + 评语」，条目之间空一行。 */
export function buildCommentBlocks(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => `${commentHeading(row)}\n${normalizedComment(row.comment)}`)
    .join('\n\n');
}

export function buildTxt(rows, { className = '我的班级', exportedAt = new Date() } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const blocks = buildCommentBlocks(list);
  return [
    `小满评语 · ${String(className || '我的班级').trim() || '我的班级'}`,
    `导出时间：${formatExportTime(exportedAt)}`,
    `共 ${list.length} 位学生`,
    '',
    blocks,
    '',
  ].join('\n');
}

/** CSV 字段转义：包含逗号、引号或换行时用双引号包裹，内部引号翻倍。 */
export function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV 列：学号,姓名,评语,字数（不含 BOM；下载时由调用方补 UTF-8 BOM）。 */
export function buildCsv(rows) {
  const lines = ['学号,姓名,评语,字数'];
  for (const row of Array.isArray(rows) ? rows : []) {
    lines.push(
      [
        row.studentNo || '',
        row.name || '',
        normalizedComment(row.comment),
        Number.isFinite(Number(row.charCount)) ? Number(row.charCount) : 0,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}
