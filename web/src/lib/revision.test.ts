import { describe, expect, it } from 'vitest'
import { suggestRevision } from './revision'
import type { Finding } from './types'

function finding(overrides: Partial<Finding>): Finding {
  return {
    clause_index: 1,
    clause_title: '',
    clause_excerpt: '',
    risk_level: 'high',
    risk_level_name: '高风险',
    scenario: '',
    citations: [],
    advice: '',
    script: '',
    extra_checks: [],
    confidence: '高',
    llm_verified: false,
    evidence_quote: '',
    ...overrides,
  }
}

describe('suggestRevision', () => {
  it('押金场景给出退还期限与凭证要求', () => {
    const suggestion = suggestRevision(finding({ scenario: '押金不退', advice: '押金条款模糊' }))
    expect(suggestion.text).toContain('押金')
    expect(suggestion.text).toContain('凭证')
    expect(suggestion.note).toContain('退还')
  })

  it('违约金场景给出上限表述', () => {
    const suggestion = suggestRevision(finding({ scenario: '违约金过高' }))
    expect(suggestion.text).toContain('30%')
  })

  it('社保与试用期场景能匹配', () => {
    expect(suggestRevision(finding({ scenario: '不缴社保' })).text).toContain('社会保险')
    expect(suggestRevision(finding({ scenario: '试用期过长' })).text).toContain('试用期')
  })

  it('没有匹配时只返回建议说明', () => {
    const suggestion = suggestRevision(finding({ scenario: '其他问题', advice: '请律师核对' }))
    expect(suggestion.text).toBe('')
    expect(suggestion.note).toBe('请律师核对')
  })
})
