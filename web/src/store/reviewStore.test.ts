import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReviewResult } from '@/lib/types'
import { clearClientData } from './reviewStore'

const SESSION_KEY = 'clauseguard.session.v1'

const result = {
  category: 'rental',
  category_name: '房屋租赁合同',
  engine_mode: 'rule',
  notes: [],
  injection: { detected: false, hits: [] },
  clauses: [{ index: 1, title: '第一条', text: '租金每月 2000 元。', is_preamble: false }],
  findings: [{
    clause_index: 1, clause_title: '第一条 租金', clause_excerpt: '租金每月 2000 元。',
    risk_level: 'high', risk_level_name: '高风险', scenario: '押金不退', citations: [],
    advice: '补充退还期限。', script: '能否写明退还期限？', extra_checks: [], confidence: '高',
    llm_verified: false, evidence_quote: '租金每月 2000 元。',
  }],
  tools: [],
  risk_score: 70,
  verdict: '谨慎签署',
  verdict_level: 'high',
  steps: [],
  llm_stats: { verified: 0, dropped: 0, rejected: 0, citation_warn: 0 },
  retrieval: { method: 'bm25', corpus_size: 22 },
  stats: { clause_count: 1, finding_count: 1, high_risk: 1, elapsed_ms: 120 },
  disclaimer: '仅供参考',
} as unknown as ReviewResult

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})

describe('reviewStore 会话持久化', () => {
  it('人工核对标记写入本地存储', async () => {
    const { useReviewStore } = await import('./reviewStore')
    useReviewStore.getState().setText('一份足够长的合同正文，用于校验人工核对标记的持久化。')
    useReviewStore.setState({ phase: 'done', result })
    useReviewStore.getState().toggleChecked(3)

    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) ?? '{}') as { checked?: number[] }
    expect(saved.checked).toEqual([3])

    useReviewStore.getState().toggleChecked(3)
    expect(useReviewStore.getState().checked).toEqual([])
  })

  it('修改正文会清空已保存的会话', async () => {
    const { useReviewStore } = await import('./reviewStore')
    useReviewStore.getState().setText('第一份合同正文，长度足够触发状态。')
    useReviewStore.setState({ phase: 'done', result })
    useReviewStore.getState().toggleChecked(1)
    expect(localStorage.getItem(SESSION_KEY)).not.toBeNull()

    useReviewStore.getState().setText('第二份合同正文，内容已经不同了。')
    expect(localStorage.getItem(SESSION_KEY)).toBeNull()
    expect(useReviewStore.getState().result).toBeNull()
  })

  it('刷新后恢复上次的审查结果', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ version: 1, text: '恢复用的合同正文内容，长度足够。', result, checked: [1] }))
    const { useReviewStore } = await import('./reviewStore')
    expect(useReviewStore.getState().phase).toBe('done')
    expect(useReviewStore.getState().checked).toEqual([1])
    expect(useReviewStore.getState().findings).toHaveLength(1)
  })

  it('版本不匹配或数据损坏时忽略存档', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ version: 99, text: '旧版本数据', result }))
    const { useReviewStore } = await import('./reviewStore')
    expect(useReviewStore.getState().phase).toBe('idle')
  })

  it('撤销上一步可以恢复修订稿', async () => {
    const { useReviewStore } = await import('./reviewStore')
    useReviewStore.getState().setText('一份足够长的合同正文，用于测试撤销。')
    useReviewStore.setState({ phase: 'done', result })
    const store = useReviewStore.getState()
    store.applyEdit(1, '修改后的条款文本')
    expect(useReviewStore.getState().draft).toContain('修改后的条款文本')
    useReviewStore.getState().undoEdit()
    expect(useReviewStore.getState().draft).not.toContain('修改后的条款文本')
  })

  it('最近合同可保存、载入与删除', async () => {
    const { useReviewStore } = await import('./reviewStore')
    useReviewStore.getState().setText('一份足够长的合同正文，用于测试最近合同。')
    useReviewStore.setState({ phase: 'done', result })
    useReviewStore.getState().saveRecent()
    const recent = useReviewStore.getState().recent
    expect(recent).toHaveLength(1)

    useReviewStore.getState().openRecent(recent[0].id)
    expect(useReviewStore.getState().text).toContain('最近合同')
    expect(useReviewStore.getState().result).toBeNull()

    useReviewStore.getState().removeRecent(recent[0].id)
    expect(useReviewStore.getState().recent).toHaveLength(0)
  })

  it('清除本机数据会删除会话、合同与批注', () => {
    localStorage.setItem('clauseguard.session.v1', '{}')
    localStorage.setItem('clauseguard.docs.v1', '[]')
    localStorage.setItem('clauseguard.ink.v1.abc', '{}')
    localStorage.setItem('other.key', 'keep')
    clearClientData()
    expect(localStorage.getItem('clauseguard.session.v1')).toBeNull()
    expect(localStorage.getItem('clauseguard.docs.v1')).toBeNull()
    expect(localStorage.getItem('clauseguard.ink.v1.abc')).toBeNull()
    expect(localStorage.getItem('other.key')).toBe('keep')
  })
})
