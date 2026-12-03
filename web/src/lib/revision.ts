import type { Finding } from './types'

export interface RevisionSuggestion {
  /** 可直接替换条款正文的建议文本；为空表示只能给出协商建议 */
  text: string
  note: string
}

interface Rule {
  match: RegExp
  text: string
  note: string
}

const RULES: Rule[] = [
  {
    match: /押金|保证金/,
    text: '押金为人民币〔金额〕元。乙方退房并结清租金、水电等费用后 7 日内，甲方应将押金全额退还；如需扣除，应逐项书面列明并提供凭证。',
    note: '把退还时限、扣款标准、凭证义务写进条款，避免“视情况退还”。',
  },
  {
    match: /违约金|赔偿金/,
    text: '任何一方违约，违约金以守约方的实际损失为限，最高不超过合同总金额的 30%，计算方式应在本条中写明。',
    note: '违约金应以实际损失为限，过高的部分法院可能不予支持。',
  },
  {
    match: /单方|调岗|调整|涨租|变更/,
    text: '甲方调整岗位、工作地点、租金或薪酬标准，应经乙方书面同意；未取得同意的，仍按原约定履行。',
    note: '删除“单方调整、无条件服从”一类表述，改为协商一致。',
  },
  {
    match: /社保|社会保险/,
    text: '甲方自用工之日起为乙方依法缴纳社会保险，不得以现金补贴代替。',
    note: '缴纳社保是法定义务，不能通过约定排除。',
  },
  {
    match: /试用期/,
    text: '试用期不超过法律规定的期限，试用期工资不低于本单位相同岗位最低档工资或合同约定工资的 80%。',
    note: '试用期长度与工资比例都有法定上限。',
  },
  {
    match: /维修|修缮/,
    text: '房屋主体结构及附属设施的维修由甲方负责；因乙方使用不当造成的损坏，由乙方负责修复。',
    note: '出租人负有维修义务，不能全部转嫁给承租人。',
  },
  {
    match: /退费|退课|退款/,
    text: '乙方在开课前可无条件退费；开课后按已完成课时比例扣除，剩余费用应在 15 日内退还，相关分期款项同步终止。',
    note: '把退费比例、期限与分期处理写清楚，避免“概不退费”。',
  },
  {
    match: /工伤|意外|人身/,
    text: '实习期间甲方为乙方购买人身意外伤害保险；因工作原因受到伤害的，按工伤保险相关规定处理。',
    note: '不能通过协议免除用人单位的安全保障义务。',
  },
  {
    match: /空白|补充约定|规章制度|另行/,
    text: '本协议未尽事宜由甲乙双方另行书面约定；甲方规章制度不得单方加重乙方义务。',
    note: '避免“空白条款”和“以规章制度为准”的单方授权。',
  },
  {
    match: /仲裁|管辖|法院|诉讼/,
    text: '因本协议产生的争议，由合同履行地或被告住所地人民法院管辖。',
    note: '异地仲裁会显著提高维权成本，可改为法定管辖。',
  },
  {
    match: /服务期|离职|解约/,
    text: '服务期与培训费用应另行书面约定；违约金不超过甲方实际支付的培训费用，并按未履行期限比例递减。',
    note: '服务期违约金不得超过实际培训费用。',
  },
]

export function suggestRevision(finding: Finding): RevisionSuggestion {
  const haystack = `${finding.scenario} ${finding.clause_title} ${finding.advice}`
  const rule = RULES.find((item) => item.match.test(haystack))
  if (rule) return { text: rule.text, note: rule.note }
  return { text: '', note: finding.advice }
}

export function riskOrder(level: string): number {
  return level === 'high' ? 0 : level === 'medium' ? 1 : 2
}
