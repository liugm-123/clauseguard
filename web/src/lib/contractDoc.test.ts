import { describe, expect, it } from 'vitest'
import { buildBlocks, contractTitle, paginate, shortHash, splitOversized } from './contractDoc'
import type { ReviewResult } from './types'

const contract = `房屋租赁合同

出租方（甲方）：王某
承租方（乙方）：李某

第一条 租金
月租金为人民币 2000 元。

第二条 押金
押金为人民币 4000 元，退房时视情况退还。`

describe('buildBlocks', () => {
  it('没有审查结果时按“第 X 条”切分', () => {
    const blocks = buildBlocks(contract, null)
    expect(blocks.length).toBe(3)
    expect(blocks[0].isPreamble).toBe(true)
    expect(blocks[1].title).toBe('第一条 租金')
    expect(blocks[2].title).toBe('第二条 押金')
  })

  it('有审查结果时沿用服务端条款并挂上风险', () => {
    const result = {
      clauses: [
        { index: 1, title: '第一条 租金', text: '第一条 租金\n月租金为人民币 2000 元。', is_preamble: false },
        { index: 2, title: '第二条 押金', text: '第二条 押金\n押金为人民币 4000 元。', is_preamble: false },
      ],
      findings: [{ clause_index: 2, risk_level: 'high' }],
    } as unknown as ReviewResult
    const blocks = buildBlocks(contract, result)
    expect(blocks).toHaveLength(2)
    expect(blocks[1].risk).toBe('high')
  })
})

describe('splitOversized', () => {
  it('超长条款会被拆成多块且保持序号', () => {
    const long = `第一条 长条款\n${'这是一段很长的合同内容。'.repeat(200)}`
    const [block] = buildBlocks(long, null)
    const split = splitOversized([block], 300)
    expect(split.length).toBeGreaterThan(1)
    expect(new Set(split.map((item) => item.index)).size).toBe(1)
  })
})

describe('paginate', () => {
  it('按高度分页', () => {
    const blocks = Array.from({ length: 5 }, (_, index) => ({
      key: `b${index}`, index: index + 1, title: '', text: '', isPreamble: false,
    }))
    const pages = paginate(blocks, [100, 100, 100, 100, 100], 320, 10)
    expect(pages).toHaveLength(2)
    expect(pages[0].blocks).toHaveLength(3)
    expect(pages[1].blocks).toHaveLength(2)
  })
})

describe('contractTitle', () => {
  it('取第一行作为标题，过长时回退', () => {
    expect(contractTitle(contract)).toBe('房屋租赁合同')
    expect(contractTitle('很长的首行'.repeat(20), '合同文本')).toBe('合同文本')
  })
})

describe('shortHash', () => {
  it('相同文本得到相同哈希', () => {
    expect(shortHash('abc')).toBe(shortHash('abc'))
    expect(shortHash('abc')).not.toBe(shortHash('abd'))
  })
})
