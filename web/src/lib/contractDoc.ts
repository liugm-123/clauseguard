import type { Finding, ReviewResult, RiskLevel } from './types'

export interface DocBlock {
  key: string
  index: number
  title: string
  text: string
  isPreamble: boolean
  risk?: RiskLevel
  finding?: Finding
}

const CLAUSE_LINE = /^\s*第[一二三四五六七八九十百零〇\d]+条/

/** 没有审查结果时，用条款编号把正文切成块；有结果时优先使用服务端的切分。 */
export function buildBlocks(text: string, result: ReviewResult | null): DocBlock[] {
  if (result?.clauses?.length) {
    return result.clauses.map((clause) => {
      const finding = result.findings.find((item) => item.clause_index === clause.index)
      return {
        key: `c-${clause.index}`,
        index: clause.index,
        title: clause.title,
        text: clause.text,
        isPreamble: clause.is_preamble,
        risk: finding?.risk_level,
        finding,
      }
    })
  }

  const blocks: DocBlock[] = []
  let current: string[] = []
  const flush = () => {
    if (!current.length) return
    const body = current.join('\n').trim()
    if (!body) {
      current = []
      return
    }
    const firstLine = body.split('\n')[0].trim()
    const isClause = CLAUSE_LINE.test(firstLine)
    blocks.push({
      key: `p-${blocks.length}`,
      index: blocks.length + 1,
      title: isClause ? firstLine : '',
      text: body,
      isPreamble: blocks.length === 0 && !isClause,
    })
    current = []
  }

  for (const line of text.split('\n')) {
    if (CLAUSE_LINE.test(line) && current.length) flush()
    current.push(line)
  }
  flush()
  return blocks
}

/** 单块过长时按段落/句号切分，避免一页塞不下。 */
export function splitOversized(blocks: DocBlock[], maxChars = 760): DocBlock[] {
  const out: DocBlock[] = []
  for (const block of blocks) {
    if (block.text.length <= maxChars) {
      out.push(block)
      continue
    }
    const chunks: string[] = []
    let rest = block.text
    while (rest.length > maxChars) {
      const window = rest.slice(0, maxChars)
      const breakAt = Math.max(window.lastIndexOf('\n'), window.lastIndexOf('。'), window.lastIndexOf('；'))
      const cut = breakAt > maxChars * 0.4 ? breakAt + 1 : maxChars
      chunks.push(rest.slice(0, cut))
      rest = rest.slice(cut)
    }
    if (rest.trim()) chunks.push(rest)
    chunks.forEach((chunk, position) => {
      out.push({
        ...block,
        key: `${block.key}-${position}`,
        title: position === 0 ? block.title : '',
        text: chunk.trim(),
      })
    })
  }
  return out
}

export interface PaperPage {
  blocks: DocBlock[]
  page: number
}

/** 按实测高度分页：measure 返回每块渲染高度（含块间距）。 */
export function paginate(blocks: DocBlock[], heights: number[], contentHeight: number, gap: number): PaperPage[] {
  const pages: PaperPage[] = []
  let current: DocBlock[] = []
  let used = 0
  blocks.forEach((block, position) => {
    const height = heights[position] ?? 0
    const gapBefore = current.length ? gap : 0
    if (current.length && used + gapBefore + height > contentHeight) {
      pages.push({ blocks: current, page: pages.length + 1 })
      current = []
      used = 0
    }
    current.push(block)
    used += (current.length > 1 ? gap : 0) + height
  })
  if (current.length || !pages.length) pages.push({ blocks: current, page: pages.length + 1 })
  return pages
}

export function contractTitle(text: string, fallback = '合同文本'): string {
  const first = text.split('\n').map((line) => line.trim()).find(Boolean) ?? ''
  return first.length > 0 && first.length <= 40 ? first : fallback
}

export function shortHash(text: string): string {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}
