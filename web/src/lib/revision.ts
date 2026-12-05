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
    match: /单方|调岗|调整|涨租|上调|变更|解除/,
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
    match: /转租|转借/,
    text: '乙方转租须事先取得甲方书面同意；未经同意转租的，甲方可解除合同并要求恢复原状，不得没收全部租金。',
    note: '转租限制可以保留，但“没收全部租金”缺乏依据。',
  },
  {
    match: /提前退租|提前解约|通知期/,
    text: '乙方提前退租应提前 30 日书面通知甲方；甲方应退还未实际使用期间的租金，不得没收全部租金。',
    note: '提前退租应约定通知期与结算方式，而不是一律没收。',
  },
  {
    match: /竞业|同业/,
    text: '竞业限制期限不超过二年，甲方应按月支付经济补偿；未支付补偿的，乙方不受竞业限制约束。',
    note: '竞业限制必须约定补偿，否则对劳动者没有约束力。',
  },
  {
    match: /培训贷|分期|贷款/,
    text: '培训费用与分期贷款应分别列明；因甲方原因无法继续培训的，乙方有权解除合同并停止还款。',
    note: '培训与贷款是两份关系，退课应同步处理分期。',
  },
  {
    match: /服务期|离职|解约/,
    text: '服务期与培训费用应另行书面约定；违约金不超过甲方实际支付的培训费用，并按未履行期限比例递减。',
    note: '服务期违约金不得超过实际培训费用。',
  },
]

export function suggestRevision(finding: Finding): RevisionSuggestion {
  const rule = findRule(finding)
  if (rule) return { text: rule.text, note: rule.note }
  return { text: '', note: finding.advice }
}

export interface RevisionPlan extends RevisionSuggestion {
  /** 是否可一键替换 */
  replaceable: boolean
  /** 被替换的原句（无匹配时为空） */
  before: string
  /** 替换后的句子 */
  after: string
  /** 替换后的完整条款文本 */
  clause: string
}

function findRule(finding: Finding): Rule | undefined {
  // 只按「风险场景 + 条款标题」匹配：advice 里常出现通用词（违约金等），会造成误配
  const haystack = `${finding.scenario} ${finding.clause_title}`
  return RULES.find((item) => item.match.test(haystack))
}

function splitTitle(clauseText: string): { title: string; body: string } {
  const lines = clauseText.split('\n')
  if (/^\s*第[一二三四五六七八九十百零〇\d]+条/.test(lines[0] ?? '')) {
    return { title: lines[0].trim(), body: lines.slice(1).join('\n').trim() }
  }
  return { title: '', body: clauseText.trim() }
}

function splitSentences(body: string): string[] {
  return body.match(/[^。；;！？\n]+[。；;！？]?/g)?.map((item) => item.trim()).filter(Boolean) ?? []
}

function fillAmounts(template: string, source: string): string {
  const amount = source.match(/(\d[\d,.]*)\s*元/)
  if (amount) return template.replace('〔金额〕', `${amount[1]} 元`)
  // 找不到金额时，去掉带占位符的那一句，避免把「____ 元」写进合同
  return template.replace(/[^。；]*〔金额〕[^。；]*[。；]?/g, '').trim()
}

function dropDuplicateAmount(text: string, body: string): string {
  const first = text.match(/^[^。；]*[。；]/)?.[0] ?? ''
  if (!first || !/押金|违约金/.test(first)) return text
  const amount = first.match(/\d[\d,.]*\s*元/)
  if (!amount) return text
  const normalized = amount[0].replace(/\s+/g, '')
  if (body.replace(/\s+/g, '').includes(normalized)) return text.slice(first.length).trim()
  return text
}

/** 生成「一键替换」方案：定位风险句，用建议句替换，保留条款标题与其余内容。 */
export function planRevision(clauseText: string, finding: Finding): RevisionPlan {
  const suggestion = suggestRevision(finding)
  const { title, body } = splitTitle(clauseText)
  const sentences = splitSentences(body)
  const rule = findRule(finding)
  const riskWords = /视情况|酌情|决定是否|不予|概不|自行承担|无条件|视为|单方|有权/

  const candidates = rule ? sentences.filter((sentence) => rule.match.test(sentence)) : []
  const quote = finding.evidence_quote?.trim() ?? ''
  const byQuote = quote ? sentences.find((sentence) => sentence.includes(quote)) : undefined
  const risky = byQuote
    ?? candidates.find((sentence) => riskWords.test(sentence))
    ?? candidates[0]

  const filled = suggestion.text ? fillAmounts(suggestion.text, `${title}\n${body}`) : ''
  const after = filled ? dropDuplicateAmount(filled, body) : ''

  if (!suggestion.text) {
    return { ...suggestion, replaceable: false, before: '', after: '', clause: clauseText }
  }

  let replacedBody: string
  let before = ''
  if (risky) {
    before = risky
    const position = body.indexOf(risky)
    if (position >= 0) {
      let end = position + risky.length
      // 吸收紧随其后的“视为/否则/不同意”结论句，避免留下自相矛盾的尾巴
      const tail = body.slice(end)
      const conclusion = tail.match(/^\s*([^。；\n]*(?:视为|否则|不同意|不予|没收|自行承担)[^。；\n]*[。；]?)/)
      if (conclusion) end += conclusion[0].length
      replacedBody = `${body.slice(0, position)}${after}${body.slice(end)}`
    } else {
      replacedBody = `${body}\n${after}`
    }
  } else {
    before = sentences[0] ?? body
    replacedBody = `${body}\n${after}`
  }

  const clause = title ? `${title}\n${replacedBody.trim()}` : replacedBody.trim()
  return { ...suggestion, replaceable: clause !== clauseText, before, after, clause }
}

export function riskOrder(level: string): number {
  return level === 'high' ? 0 : level === 'medium' ? 1 : 2
}
