import { lazy, Suspense, useEffect, useRef, useState, type MouseEvent } from 'react'
import clsx from 'clsx'
import { AlertTriangle, ArrowRight, MessageSquareQuote, ScrollText, ShieldAlert, X } from 'lucide-react'
import { ClausePane } from '@/components/ClausePane'
import { ContractInput } from '@/components/ContractInput'
import { FindingPane } from '@/components/FindingPane'
import { Header } from '@/components/Header'
import { LetterModal } from '@/components/LetterModal'
import { LoginGate } from '@/components/LoginGate'
import { PipelineBar } from '@/components/PipelineBar'
import { RightPane } from '@/components/RightPane'
import { ReviewGuide } from '@/components/ReviewGuide'
import { ReportExportButton } from '@/components/ReportExportButton'
import { Stepper, type WorkspaceStep } from '@/components/Stepper'
import { Welcome } from '@/components/Welcome'
import { getSample } from '@/lib/api'
import type { RiskLevel } from '@/lib/types'
import { useAuthStore } from '@/store/authStore'
import { clearClientData, useReviewStore } from '@/store/reviewStore'
import { useToast } from '@/store/toastStore'

const ContractPaper = lazy(() => import('@/components/ContractPaper').then((module) => ({ default: module.ContractPaper })))
const RevisionPanel = lazy(() => import('@/components/RevisionPanel').then((module) => ({ default: module.RevisionPanel })))

function ViewLoading() {
  return <div className="panel mx-4 mt-4 p-10 text-center text-sm text-slate-400 md:mx-6">正在载入视图…</div>
}

type MobileTab = 'clause' | 'finding' | 'right'
const riskPriority: RiskLevel[] = ['high', 'medium', 'low']
const isWorkspaceLocation = () => new URLSearchParams(window.location.search).get('view') === 'review'

function Toast() {
  const { message, tone, visible, hide } = useToast()
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-0 bottom-14 z-[60] flex justify-center px-4"
    >
      {message && (
        <div
          className={clsx(
            'flex items-center gap-2 rounded-lg px-4 py-2.5 text-center text-[13px] shadow-xl transition-all duration-300',
            visible ? 'pointer-events-auto translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0',
            tone === 'error' ? 'bg-risk-high text-white' : tone === 'success' ? 'bg-risk-low text-[#04220f]' : 'bg-accent text-white',
          )}
          onClick={hide}
        >
          {message}
        </div>
      )}
    </div>
  )
}

function ErrorBanner() {
  const error = useReviewStore((s) => s.error)
  const phase = useReviewStore((s) => s.phase)
  if (!error || phase === 'reviewing') return null
  return (
    <div id="review-error" role="alert" tabIndex={-1} className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-risk-high/40 bg-risk-high/[0.1] px-3 py-2 text-[12.5px] text-risk-high md:mx-6">
      <AlertTriangle className="mt-[1px] h-3.5 w-3.5 shrink-0" />
      <span className="flex-1">{error}</span>
      <button
        className="rounded p-0.5 hover:bg-white/10"
        onClick={() => useReviewStore.setState({ error: null })}
        aria-label="关闭提示"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  )
}

export default function App() {
  const authed = useAuthStore((s) => s.authed)
  const logout = useAuthStore((s) => s.logout)
  const loadSamples = useReviewStore((s) => s.loadSamples)
  const phase = useReviewStore((s) => s.phase)
  const findings = useReviewStore((s) => s.findings)
  const result = useReviewStore((s) => s.result)
  const text = useReviewStore((s) => s.text)
  const recent = useReviewStore((s) => s.recent)
  const openRecent = useReviewStore((s) => s.openRecent)
  const removeRecent = useReviewStore((s) => s.removeRecent)
  const focusRevision = useReviewStore((s) => s.focusRevision)
  const showToast = useToast((s) => s.show)
  const [inWorkspace, setInWorkspace] = useState(isWorkspaceLocation)
  const [step, setStep] = useState<WorkspaceStep>(() => (useReviewStore.getState().result ? 'report' : 'input'))
  const [letterOpen, setLetterOpen] = useState(false)
  const [mobileTab, setMobileTab] = useState<MobileTab>('finding')
  const [toolsOpen, setToolsOpen] = useState(false)
  const [demoLoading, setDemoLoading] = useState(false)
  const slow = useReviewStore((s) => s.slow)
  const sessionDegraded = useReviewStore((s) => s.sessionDegraded)
  const [scriptRequest, setScriptRequest] = useState(0)
  const [clauseRequest, setClauseRequest] = useState(0)
  const [panelFocus, setPanelFocus] = useState<{ id: string } | null>(null)
  const demoStarted = useRef(false)
  const movePageFocus = useRef(false)

  useEffect(() => {
    if (inWorkspace && !useReviewStore.getState().samples.length) void loadSamples()
  }, [inWorkspace, loadSamples])

  useEffect(() => {
    const onPopState = () => {
      if (isWorkspaceLocation() === inWorkspace) return
      movePageFocus.current = true
      setInWorkspace(isWorkspaceLocation())
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [inWorkspace])

  useEffect(() => {
    if (!inWorkspace) setLetterOpen(false)
    if (!movePageFocus.current) return
    movePageFocus.current = false
    window.scrollTo(0, 0)
    document.getElementById(inWorkspace ? 'review-main' : 'welcome-title')?.focus({ preventScroll: true })
  }, [inWorkspace])

  useEffect(() => {
    if (!inWorkspace) return
    const onKey = (event: KeyboardEvent) => {
      if (!letterOpen && !event.defaultPrevented && !event.repeat && !event.isComposing && (event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault()
        void useReviewStore.getState().runReview()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inWorkspace, letterOpen])

  useEffect(() => {
    if (phase === 'reviewing') {
      setMobileTab('finding')
      setToolsOpen(false)
    }
    if (!result) setLetterOpen(false)
    if (demoStarted.current && phase !== 'reviewing') {
      demoStarted.current = false
      if (inWorkspace && (phase === 'done' || phase === 'error')) document.getElementById(phase === 'done' ? 'report-title' : 'review-error')?.focus()
    }
  }, [inWorkspace, phase, result])

  const navigate = (workspace: boolean) => {
    const url = new URL(window.location.href)
    if (workspace) url.searchParams.set('view', 'review')
    else url.searchParams.delete('view')
    url.hash = ''
    window.history.pushState(null, '', url)
    movePageFocus.current = true
    setInWorkspace(workspace)
  }

  const followPageLink = (event: MouseEvent<HTMLAnchorElement>, workspace: boolean) => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    navigate(workspace)
  }

  const startDemo = async (sampleId: string, fallback: string) => {
    const state = useReviewStore.getState()
    if (state.phase === 'reviewing' || demoLoading) return
    if (state.text.trim() && !window.confirm('审查示例会替换工作台中的合同及报告，继续吗？')) return
    setDemoLoading(true)
    let text = fallback
    try {
      text = await getSample(sampleId)
    } catch {
      /* 服务不可用时退回内置短示例，至少能演示界面 */
    } finally {
      setDemoLoading(false)
    }
    demoStarted.current = true
    navigate(true)
    const current = useReviewStore.getState()
    current.setText(text)
    void current.runReview()
  }

  useEffect(() => {
    if (panelFocus) document.getElementById(panelFocus.id)?.focus()
  }, [panelFocus])

  const showClause = () => {
    setMobileTab('clause')
    setClauseRequest((count) => count + 1)
    setPanelFocus({ id: 'review-panel-clause' })
  }

  const showTools = () => {
    setMobileTab('right')
    setToolsOpen(true)
    setPanelFocus({ id: 'review-panel-right' })
  }

  const showWorkspace = phase === 'reviewing' || phase === 'done'
  const priorityFinding = result && riskPriority.map((level) => result.findings.find((finding) =>
    finding.risk_level === level && result.clauses.some((clause) => clause.index === finding.clause_index),
  )).find((finding) => finding !== undefined)

  const rerunDraft = () => {
    const state = useReviewStore.getState()
    state.setText(state.draft)
    setStep('input')
    void useReviewStore.getState().runReview()
  }

  const handleLogout = () => {
    if (!window.confirm('退出登录？本机保存的合同、批注与修订记录会一并清除。')) return
    clearClientData()
    useReviewStore.getState().reset()
    logout()
  }

  const previousPhase = useRef(phase)
  useEffect(() => {
    if (previousPhase.current === 'reviewing' && phase === 'done') setStep('report')
    previousPhase.current = phase
  }, [phase])

  useEffect(() => {
    if (!text.trim() && step !== 'input') setStep('input')
  }, [step, text])

  if (!authed) return <LoginGate />
  if (!inWorkspace) return <Welcome onEnter={(event) => followPageLink(event, true)} onDemoStart={startDemo} demoDisabled={phase === 'reviewing' || demoLoading} demoLoading={demoLoading} />

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1560px] flex-col">
      <Header onHome={(event) => followPageLink(event, false)} onLogout={handleLogout} onEdit={() => setStep('input')} onReport={() => setStep('report')} />
      <main id="review-main" aria-label="合同审查工作台" tabIndex={-1}>
      <ErrorBanner />
      {sessionDegraded && (
        <p role="status" className="mx-4 mt-3 rounded-lg border border-risk-medium/40 bg-risk-medium/[0.08] px-3 py-2 text-xs leading-5 text-risk-medium md:mx-6">
          上次的审查报告超出本机存储上限，只恢复了合同正文与修订稿。请重新审查以获得最新报告。
        </p>
      )}

      <Stepper current={step} onSelect={setStep} hasText={Boolean(text.trim())} hasResult={Boolean(result)} />

      {step === 'input' && <>
        <div className="mx-4 mt-4 md:mx-6">
          <p className="step-eyebrow">步骤 1 / 4</p>
          <h2 className="editorial-title mt-1 text-2xl font-semibold text-white sm:text-3xl">把合同交给审查台</h2>
          <p className="mt-2 max-w-2xl text-sm leading-7 text-slate-400">
            粘贴、导入或拍照。文件只在浏览器内解析，审查默认使用规则引擎，不调用外部模型。
          </p>
        </div>
        <ContractInput />
        {recent.length > 0 && (
          <section className="mx-4 mt-5 md:mx-6" aria-labelledby="recent-title">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="recent-title" className="step-eyebrow">最近打开（本机保存）</h3>
              <p className="text-[11px] text-slate-500">最多 5 份，载入后需要重新审查</p>
            </div>
            <ul className="mt-2 grid gap-2 md:grid-cols-2">
              {recent.map((doc) => (
                <li key={doc.id} className="panel flex items-center justify-between gap-3 px-4 py-3">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => {
                      openRecent(doc.id)
                      showToast('已载入历史合同，请重新开始审查', 'info')
                    }}
                  >
                    <p className="truncate text-[13px] font-medium text-slate-100">{doc.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {new Date(doc.at).toLocaleString('zh-CN', { hour12: false })} ·{' '}
                      {doc.verdict ? `上次：${doc.verdict}（高风险 ${doc.high ?? 0}）` : `${doc.findings} 处风险`}
                    </p>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost min-h-9 px-2 text-[11px]"
                    aria-label={`删除 ${doc.title}`}
                    onClick={() => removeRecent(doc.id)}
                  >
                    删除
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="mx-4 mt-4 grid gap-3 md:mx-6 md:grid-cols-3">
          {[
            ['先脱敏，再审查', '姓名、证件号、电话可以替换成「甲方/乙方」；正文不会被上传到模型。'],
            ['逐条核对，而不是通读', '审查按「第 X 条」切分，风险点会对应到具体条款与法律依据。'],
            ['批注与改写都可以导出', '纸面红笔批注、修订后的正式合同，都能打印或另存为 PDF。'],
          ].map(([title, detail]) => (
            <div key={title} className="panel p-4">
              <p className="text-[13px] font-semibold text-slate-100">{title}</p>
              <p className="mt-1.5 text-xs leading-6 text-slate-400">{detail}</p>
            </div>
          ))}
        </div>
      </>}

      {step === 'paper' && <>
        <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 md:mx-6">
          <p className="step-eyebrow">步骤 3 / 4 · 纸质批注</p>
          <button type="button" className="btn-ghost min-h-9 text-xs" onClick={() => setStep('revise')}>下一步：修订合同</button>
        </div>
        <Suspense fallback={<ViewLoading />}>
          <ContractPaper
            text={text}
            result={result}
            onRevise={(index, quote) => {
              focusRevision(index, quote)
              setStep('revise')
            }}
          />
        </Suspense>
      </>}
      {step === 'revise' && <>
        <p className="step-eyebrow mx-4 mt-4 md:mx-6">步骤 4 / 4 · 合同修订</p>
        <Suspense fallback={<ViewLoading />}>
          <RevisionPanel onRerun={rerunDraft} />
        </Suspense>
      </>}

      {step === 'report' && <>
      <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 md:mx-6">
        <p className="step-eyebrow">步骤 2 / 4 · 风险报告</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost min-h-9 text-xs" onClick={() => setStep('paper')}>在纸面上批注</button>
          <button type="button" className="btn-ghost min-h-9 text-xs" onClick={() => setStep('revise')}>去修订合同</button>
        </div>
      </div>

      {result && (
        <section aria-labelledby="report-title" className="report-summary mx-4 mt-4 rounded-xl border border-[#344157] px-5 py-5 md:mx-6 md:px-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#d7bd89]">审查报告 · {result.category_name}</p>
            <h2 id="report-title" tabIndex={-1} aria-live="polite" className="editorial-title mt-1 text-2xl font-semibold text-white sm:text-3xl">{result.findings.length ? `发现 ${result.findings.length} 处需关注的条款` : '本次未检出明显风险'}</h2>
            <p className="mt-2 text-xs leading-5 text-slate-300">{result.engine_mode === 'llm' ? `AI 复核确认 ${result.llm_stats.verified} 条` : '规则审查结果，未经 AI 复核'} · 结果不构成法律意见</p>
          </div>
          <ReportExportButton result={result} />
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[#344157] pt-4 sm:grid-cols-4">
            {[
              { label: '已检查条款', count: result.clauses.filter((clause) => !clause.is_preamble).length, tone: 'text-slate-100' },
              { label: '高风险', count: result.stats.high_risk, tone: 'text-risk-high' },
              { label: '中风险', count: result.findings.filter((finding) => finding.risk_level === 'medium').length, tone: 'text-risk-medium' },
              { label: '一般提示', count: result.findings.filter((finding) => finding.risk_level === 'low').length, tone: 'text-slate-200' },
            ].map(({ label, count, tone }) => (
              <div key={label} className="border-l border-[#425168] pl-3">
                <dt className="text-xs text-slate-300">{label}</dt>
                <dd className={clsx('mt-1 text-xl font-semibold tabular-nums', tone)}>{count}</dd>
              </div>
            ))}
          </dl>
          {result.clauses.some((clause) => clause.is_preamble) && <p className="mt-3 text-xs text-slate-400">已检查条款数不含合同开头的主体与标的说明。</p>}
          {priorityFinding && (
            <div className="priority-review mt-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-1 px-3 py-2 sm:px-4">
              <div className="min-w-0 flex-1 basis-[12rem] break-words">
                <p className="text-xs font-semibold text-[#e2cba0]">建议先核对 · {priorityFinding.risk_level_name}</p>
                <p className="mt-1 text-base font-medium text-slate-100">{priorityFinding.scenario} <span className="text-sm font-normal text-slate-300">· {priorityFinding.clause_title}</span></p>
              </div>
              <button type="button" className="btn-ghost min-h-11" aria-controls="review-panel-clause" onClick={() => {
                useReviewStore.getState().select(priorityFinding.clause_index)
                showClause()
              }}>查看原文 <ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
            </div>
          )}
        </section>
      )}
      {phase === 'reviewing' && <PipelineBar />}
      {phase === 'reviewing' && slow && (
        <p role="status" className="mx-4 mt-3 rounded-lg border border-risk-medium/40 bg-risk-medium/[0.08] px-3 py-2 text-xs leading-5 text-risk-medium md:mx-6">
          等待时间较长：免费托管对单次请求约有 60 秒上限，AI 审查可能被中断。可取消后改用规则审查（不调用外部模型）。
        </p>
      )}

      {showWorkspace && <>
      <div className="flex items-center gap-1 px-4 pt-3 lg:hidden">
        {(
          [
            { key: 'clause', label: '合同原文', icon: <ScrollText className="h-3.5 w-3.5" /> },
            { key: 'finding', label: `风险 ${findings.length}`, icon: <ShieldAlert className="h-3.5 w-3.5" /> },
            { key: 'right', label: '话术 / 工具', icon: <MessageSquareQuote className="h-3.5 w-3.5" /> },
          ] as Array<{ key: MobileTab; label: string; icon: React.ReactNode }>
        ).map((item) => (
          <button
            key={item.key}
            onClick={() => item.key === 'right' ? showTools() : setMobileTab(item.key)}
            aria-pressed={mobileTab === item.key}
            aria-controls={`review-panel-${item.key}`}
            className={clsx(
              'inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[12px]',
              mobileTab === item.key
                ? 'border-accent/60 bg-accent/10 text-white'
                : 'border-white/10 text-slate-400',
            )}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      <div className="review-tools-control mx-6 mt-3 justify-end">
        <button type="button" className="btn-ghost min-h-11" aria-expanded={toolsOpen} aria-controls="review-panel-right" onClick={() => {
          if (toolsOpen) setToolsOpen(false)
          else showTools()
        }}><MessageSquareQuote className="h-4 w-4" aria-hidden="true" />{toolsOpen ? '收起协商工具' : '展开协商工具'}</button>
      </div>

      <div className="review-workspace grid gap-3 px-4 py-3 md:px-6">
        <div id="review-panel-clause" role="region" aria-label="合同原文" tabIndex={-1} className={clsx('min-h-0 min-w-0', mobileTab !== 'clause' && 'hidden lg:block')}>
          <ClausePane locateRequest={clauseRequest} onShowFinding={() => {
            setMobileTab('finding')
            setPanelFocus({ id: 'review-panel-finding' })
          }} />
        </div>
        <div id="review-panel-finding" role="region" aria-label="风险发现" tabIndex={-1} className={clsx('min-h-0 min-w-0', mobileTab !== 'finding' && 'hidden lg:block')}>
          <FindingPane visibleOnMobile={mobileTab === 'finding'} onShowTools={() => { setScriptRequest((count) => count + 1); showTools() }} onShowClause={showClause} />
        </div>
        <div id="review-panel-right" role="region" aria-label="协商工具" tabIndex={-1} className="review-tools min-h-0 min-w-0" data-mobile-active={mobileTab === 'right'} data-tools-open={toolsOpen}>
          <RightPane key={scriptRequest} onOpenLetter={() => setLetterOpen(true)} />
        </div>
      </div>
      </>}
      {phase === 'done' && <PipelineBar />}
      </>}
      <ReviewGuide />
      </main>

      <footer className="mt-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-5 text-center text-xs text-slate-400">
        <span>审查结果仅供参考，不构成法律意见。重大合同请咨询专业律师</span>
        <span className="text-slate-600">·</span>
        <span>
          公共法律服务热线 <a href="tel:12348" className="font-semibold text-slate-200 underline underline-offset-2">12348</a>
        </span>
        <span className="hidden text-slate-600 sm:inline">·</span>
        <span className="hidden sm:inline">
          {phase === 'reviewing' ? '审查进行中' : 'Ctrl / ⌘ + Enter 启动规则审查'}
        </span>
      </footer>

      <LetterModal open={letterOpen} onClose={() => setLetterOpen(false)} />
      <Toast />
    </div>
  )
}
