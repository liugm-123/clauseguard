import { describe, expect, it } from 'vitest'
import { planRevision, suggestRevision } from './revision'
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

  it('新增模板覆盖转租、提前退租、竞业与培训贷', () => {
    expect(suggestRevision(finding({ scenario: '限制转租' })).text).toContain('转租')
    expect(suggestRevision(finding({ scenario: '提前退租没收租金' })).text).toContain('30 日')
    expect(suggestRevision(finding({ scenario: '竞业限制' })).text).toContain('经济补偿')
    expect(suggestRevision(finding({ scenario: '培训贷分期' })).text).toContain('分期贷款')
  })

  it('没有匹配时只返回建议说明', () => {
    const suggestion = suggestRevision(finding({ scenario: '其他问题', advice: '请律师核对' }))
    expect(suggestion.text).toBe('')
    expect(suggestion.note).toBe('请律师核对')
  })
})

describe('planRevision', () => {
  const clause = `第三条 租金及押金
房屋月租金为人民币 2000 元，按季度支付。乙方应在签约时向甲方支付押金人民币 4000 元。合同期满退房时，甲方验收房屋后视房屋状况决定是否退还押金及退还金额。`

  it('替换风险句并保留条款标题、金额与其余内容', () => {
    const plan = planRevision(clause, finding({
      clause_title: '第三条 租金及押金',
      scenario: '押金不退 / 押金扣除模糊',
      evidence_quote: '视房屋状况决定是否退还押金',
    }))
    expect(plan.replaceable).toBe(true)
    expect(plan.clause.startsWith('第三条 租金及押金')).toBe(true)
    expect(plan.clause).toContain('2000 元')
    expect(plan.clause).toContain('4000 元')
    expect(plan.clause).toContain('7 日内')
    expect(plan.clause).not.toContain('视房屋状况决定是否退还')
    expect(plan.clause).not.toContain('____')
    expect(plan.clause).not.toContain('〔')
  })

  it('违约金条款按句替换，其他句子保留', () => {
    const text = `第五条 违约责任
乙方应按时支付租金。乙方提前退租的，须支付违约金 6 个月租金。甲方有权单方解除合同。`
    const plan = planRevision(text, finding({ scenario: '违约金过高', evidence_quote: '6 个月租金' }))
    expect(plan.replaceable).toBe(true)
    expect(plan.clause).toContain('乙方应按时支付租金。')
    expect(plan.clause).toContain('30%')
  })

  it('没有可用建议时不可替换', () => {
    const plan = planRevision(clause, finding({ scenario: '未知风险', advice: '咨询律师' }))
    expect(plan.replaceable).toBe(false)
    expect(plan.clause).toBe(clause)
  })

  it('advice 里的通用词不会把无关条款误配成违约金模板', () => {
    const plan = planRevision('第八条 其他约定\n双方口头承诺同样有效，未尽事宜由甲方解释。', finding({
      clause_title: '第八条 其他约定',
      scenario: '阴阳合同 / 口头承诺不入合同',
      advice: '违约金条款无法覆盖实际损失，口头承诺也无法举证',
    }))
    expect(plan.replaceable).toBe(false)
  })

  it('替换风险句时一并去掉“视为违约”这类结论尾巴', () => {
    const plan = planRevision('第四条 租金调整\n租赁期内，甲方有权根据市场行情上调租金，乙方应予以接受；乙方不同意的，视为乙方违约。', finding({
      clause_title: '第四条 租金调整',
      scenario: '租期内单方涨租',
    }))
    expect(plan.replaceable).toBe(true)
    expect(plan.clause).not.toContain('视为乙方违约')
    expect(plan.clause).toContain('书面同意')
  })
})
