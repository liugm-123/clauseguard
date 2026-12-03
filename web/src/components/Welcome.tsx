import { useState } from 'react'
import clsx from 'clsx'
import { ArrowDown, ArrowRight, BriefcaseBusiness, FileCheck2, GraduationCap, House, ScanLine, ShieldCheck, Wallet } from 'lucide-react'
import { useReviewStore } from '@/store/reviewStore'

const SCENARIOS = [
  {
    label: '租房', name: '房屋租赁合同', icon: House, topic: '押金退还',
    quote: '租期届满后押金由房东酌情退还',
    detail: '合同没有写清退还期限和扣款标准。',
    script: '能否把退款期限和扣款凭证写进合同？',
    clauses: ['租金：每月租金为 2000 元，按月支付。', '押金：承租人应支付押金 4000 元。租期届满后押金由房东酌情退还，不需提供扣款凭证。', '违约：提前退租的违约金为 6 个月租金。'],
  },
  {
    label: '实习', name: '实习协议', icon: BriefcaseBusiness, topic: '实习报酬与责任',
    quote: '实习期间发生工伤由实习生自行承担',
    detail: '协议把责任全部转给实习生，应先确认保障及事故处理流程。',
    script: '能否补充实习期间的保险安排和事故处理流程？',
    clauses: ['考勤：实习时间为周一至周五，由部门安排带教。', '安全：实习期间发生工伤由实习生自行承担。', '报酬：实习补贴按月支付。'],
  },
  {
    label: '三方就业', name: '三方就业协议', icon: GraduationCap, topic: '提前解约条件',
    quote: '毕业生提前解约须支付违约金 12000 元',
    detail: '金额已写明，但触发情形、损失依据和双方责任需要核对。',
    script: '能否写清解约条件、计算依据和双方各自的责任？',
    clauses: ['报到：毕业生应按签约单位通知完成报到和档案手续。', '解约：毕业生提前解约须支付违约金 12000 元。', '衔接：报到后另行商议劳动合同条款。'],
  },
  {
    label: '培训贷', name: '培训贷合同', icon: Wallet, topic: '分期费用与退费',
    quote: '培训开课后学费不退，分期款仍须按期支付',
    detail: '退课是否终止还款并不明确，应分开核对培训与贷款约定。',
    script: '能否提供完整的分期费用，以及退课后还款如何处理？',
    clauses: ['学费：培训费为 12000 元，可通过第三方平台办理贷款分期。', '退费：培训开课后学费不退，分期款仍须按期支付。', '费用：分 12 期，另收月费率 0.8% 的服务费。'],
  },
]

const ARTICLE_NUMBERS = ['一', '二', '三']

export function Welcome() {
  const [scenarioIndex, setScenarioIndex] = useState(0)
  const scenario = SCENARIOS[scenarioIndex]
  const startDemo = () => {
    const state = useReviewStore.getState()
    const clauses = scenario.clauses.map((clause, index) => `第${ARTICLE_NUMBERS[index]}条 ${clause}`)
    state.setText([`${scenario.name}（虚构演示）`, ...clauses].join('\n'))
    void state.runReview()
  }

  return (
    <section aria-labelledby="welcome-title" className="welcome mx-4 mt-5 grid gap-7 overflow-hidden rounded-2xl border px-5 py-7 sm:px-8 md:mx-6 lg:grid-cols-[1.1fr_minmax(0,1fr)] lg:items-center lg:gap-12 lg:p-12">
      <div>
        <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-[.14em] text-[#d7bd89]">
          <ShieldCheck className="h-4 w-4" /> 学生签约辅助工具
        </div>
        <h2 id="welcome-title" className="editorial-title mt-4 text-[clamp(2rem,4vw,3.75rem)] font-semibold leading-[1.18] text-white">合同风险审查<br /><span className="text-[#d7bd89]">与签约准备</span></h2>
        <p className="mt-4 max-w-md text-sm leading-7 text-slate-300">在签署前定位需要核对的条款，查阅相关法律资料，并整理可供协商的修改建议。</p>
        <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="group" aria-label="选择示例场景">
          {SCENARIOS.map(({ label, icon: Icon }, index) => (
            <button key={label} type="button" aria-pressed={index === scenarioIndex} className={clsx('btn-ghost min-h-11', index === scenarioIndex && 'scenario-active')} onClick={() => setScenarioIndex(index)}>
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{label}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <a className="btn-primary min-h-11" href="#contract-input" onClick={() => document.getElementById('contract-input-text')?.focus({ preventScroll: true })}>审查我的合同 <ArrowDown className="h-4 w-4" /></a>
          <button type="button" className="btn-ghost min-h-11" onClick={startDemo}>审查{scenario.label}示例 <ArrowRight className="h-4 w-4" /></button>
        </div>
        <p className="mt-3 text-xs leading-6 text-slate-300">示例均为虚构 · 默认不调用外部 AI 模型</p>
      </div>
      <div className="welcome-preview min-w-0 rounded-xl border p-5 sm:p-7" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d6ccba] pb-4 text-xs font-medium text-[#62543e]">
          <span className="flex items-center gap-2"><FileCheck2 className="h-4 w-4" /> 条款审查示例</span>
          <span>案例 {String(scenarioIndex + 1).padStart(2, '0')} / 04</span>
        </div>
        <h3 className="editorial-title mt-4 text-xl font-semibold text-[#172638]">{scenario.name}</h3>
        <div className="mt-4 space-y-4">
          <div><p className="text-xs font-semibold text-[#62543e]">01 · 合同摘录</p><blockquote className="mt-1 text-base leading-7 text-[#172638]">“{scenario.quote}”</blockquote></div>
          <div className="border-l-2 border-[#a57b3e] bg-[#efe7d7] px-3 py-2.5"><p className="flex items-center gap-2 text-xs font-semibold text-[#63491e]"><ScanLine className="h-4 w-4" /> 02 · {scenario.topic}</p><p className="mt-1 text-sm leading-6 text-[#253243]">{scenario.detail}</p></div>
          <div><p className="text-xs font-semibold text-[#62543e]">03 · 协商建议</p><p className="mt-1 text-sm leading-6 text-[#253243]">“{scenario.script}”</p></div>
        </div>
      </div>
    </section>
  )
}
