import { useState, type MouseEvent } from 'react'
import clsx from 'clsx'
import { ArrowRight, FileCheck2, ShieldCheck } from 'lucide-react'

const SCENARIOS = [
  {
    sampleId: 'rental_toxic',
    label: '租房', name: '房屋租赁合同', topic: '押金退还', emphasis: '酌情',
    quote: '租期届满后押金由房东酌情退还',
    detail: '何时退还押金？扣款按什么标准？',
    script: '能否把退款期限和扣款凭证写进合同？',
    clauses: ['租金：每月租金为 2000 元，按月支付。', '押金：承租人应支付押金 4000 元。租期届满后押金由房东酌情退还，不需提供扣款凭证。', '违约：提前退租的违约金为 6 个月租金。'],
  },
  {
    sampleId: 'internship_toxic',
    label: '实习', name: '实习协议', topic: '实习安全责任', emphasis: '自行承担',
    quote: '实习期间发生工伤由实习生自行承担',
    detail: '协议把责任全部转给实习生，应先确认保障及事故处理流程。',
    script: '能否补充实习期间的保险安排和事故处理流程？',
    clauses: ['考勤：实习时间为周一至周五，由部门安排带教。', '安全：实习期间发生工伤由实习生自行承担。', '报酬：实习补贴按月支付。'],
  },
  {
    sampleId: 'tripartite_toxic',
    label: '三方就业', name: '三方就业协议', topic: '提前解约条件', emphasis: '12000 元',
    quote: '毕业生提前解约须支付违约金 12000 元',
    detail: '金额已写明，但触发情形、损失依据和双方责任需要核对。',
    script: '能否写清解约条件、计算依据和双方各自的责任？',
    clauses: ['报到：毕业生应按签约单位通知完成报到和档案手续。', '解约：毕业生提前解约须支付违约金 12000 元。', '衔接：报到后另行商议劳动合同条款。'],
  },
  {
    sampleId: 'training_loan_toxic',
    label: '培训贷', name: '培训贷合同', topic: '分期费用与退费', emphasis: '仍须按期支付',
    quote: '培训开课后学费不退，分期款仍须按期支付',
    detail: '退课是否终止还款并不明确，应分开核对培训与贷款约定。',
    script: '能否提供完整的分期费用，以及退课后还款如何处理？',
    clauses: ['学费：培训费为 12000 元，可通过第三方平台办理贷款分期。', '退费：培训开课后学费不退，分期款仍须按期支付。', '费用：分 12 期，另收月费率 0.8% 的服务费。'],
  },
]

const ARTICLE_NUMBERS = ['一', '二', '三']

export function Welcome({ onEnter, onDemoStart, demoDisabled, demoLoading = false }: {
  onEnter: (event: MouseEvent<HTMLAnchorElement>) => void
  onDemoStart: (sampleId: string, fallback: string) => void
  demoDisabled: boolean
  demoLoading?: boolean
}) {
  const [scenarioIndex, setScenarioIndex] = useState(0)
  const scenario = SCENARIOS[scenarioIndex]
  const [before, after] = scenario.quote.split(scenario.emphasis)
  const startDemo = () => {
    const clauses = scenario.clauses.map((clause, index) => `第${ARTICLE_NUMBERS[index]}条 ${clause}`)
    onDemoStart(scenario.sampleId, [`${scenario.name}（虚构演示）`, ...clauses].join('\n'))
  }

  return (
    <div className="landing-shell mx-auto flex min-h-dvh max-w-[1320px] flex-col px-5 sm:px-9 lg:px-14">
      <header className="flex items-center justify-between gap-3 border-b border-[#344157] py-5 sm:py-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="brand-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"><ShieldCheck className="h-6 w-6 text-[#e2cba0]" aria-hidden="true" /></div>
          <div><p className="editorial-title text-lg font-semibold text-white">契约哨兵</p><p className="text-[11px] font-medium tracking-[.12em] text-slate-300">CLAUSEGUARD</p></div>
        </div>
        <span className="text-right text-xs text-slate-400">学生签约辅助工具</span>
      </header>

      <main className="landing-hero grid flex-1 content-center items-center gap-8 py-8 sm:gap-10 sm:py-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-14 xl:gap-20" aria-labelledby="welcome-title">
      <div>
        <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-[.14em] text-[#d7bd89]">
          <span className="h-px w-6 bg-[#b69b67]" aria-hidden="true" /> 合同风险审查与签约准备
        </div>
        <h1 id="welcome-title" tabIndex={-1} className="editorial-title mt-5 text-[clamp(2.25rem,5.5vw,4.8rem)] font-semibold leading-[1.18] text-white">签字之前，<br /><span className="text-[#e2cba0]">先看清每一条。</span></h1>
        <p className="mt-5 max-w-md text-base leading-8 text-slate-300">为学生定位合同风险、核对原文，并准备开口协商的措辞。</p>
        <div className="mt-6">
          <a className="landing-action inline-flex min-h-12 items-center gap-3 rounded-md px-5 text-sm font-semibold" href="?view=review" onClick={onEnter}>进入审查工作台 <ArrowRight className="h-4 w-4" aria-hidden="true" /></a>
        </div>
        <p className="mt-3 text-xs leading-6 text-slate-300">默认使用规则审查，不调用外部 AI 模型</p>
      </div>
      <article className="welcome-preview min-w-0 rounded-md border px-4 py-4 sm:px-7 sm:py-5" aria-labelledby="sample-title">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#62543e]">
          <span className="flex items-center gap-2"><FileCheck2 className="h-4 w-4" aria-hidden="true" /> 合同审查样张</span>
          <span>虚构示例</span>
        </div>
        <div className="mt-2 grid grid-cols-4 border-b border-[#d6ccba]" role="group" aria-label="选择示例场景">
          {SCENARIOS.map(({ label }, index) => (
            <button key={label} type="button" aria-pressed={index === scenarioIndex} className={clsx('sample-tab', index === scenarioIndex && 'sample-tab-active')} onClick={() => setScenarioIndex(index)}>{label}</button>
          ))}
        </div>
        <div aria-live="polite" className="py-5">
          <h2 id="sample-title" className="editorial-title text-2xl font-semibold text-[#172638]">{scenario.name}</h2>
          <blockquote className="mt-3 text-base leading-8 text-[#172638]">“{before}<mark className="sample-emphasis">{scenario.emphasis}</mark>{after}。”</blockquote>
          <div className="mt-3 border-l-2 border-[#a57b3e] pl-3">
            <p className="text-xs font-semibold text-[#63491e]">批注 · {scenario.topic}</p>
            <p className="mt-1 text-sm leading-6 text-[#253243]">{scenario.detail}</p>
          </div>
          <p className="mt-4 text-sm leading-7 text-[#253243]"><strong className="mr-2 text-[#62543e]">可以这样问</strong>“{scenario.script}”</p>
        </div>
        <div className="border-t border-[#d6ccba] pt-2">
          <button type="button" className="sample-action inline-flex min-h-11 items-center gap-2 text-sm font-semibold disabled:opacity-60" disabled={demoDisabled} onClick={startDemo}>{demoLoading ? '正在载入完整示例…' : demoDisabled ? '工作台正在审查' : `审查${scenario.label}完整示例`} <ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
        </div>
      </article>
      </main>

      <footer className="flex flex-wrap justify-between gap-x-4 gap-y-2 border-t border-[#344157] py-5 text-xs leading-5 text-slate-400">
        <span>租房 / 实习 / 三方就业 / 培训贷</span>
        <span>审查结果仅供参考，不构成法律意见</span>
      </footer>
    </div>
  )
}
