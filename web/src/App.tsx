import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { AlertTriangle, MessageSquareQuote, ScrollText, ShieldAlert, X } from 'lucide-react'
import { ClausePane } from '@/components/ClausePane'
import { ContractInput } from '@/components/ContractInput'
import { FindingPane } from '@/components/FindingPane'
import { Header } from '@/components/Header'
import { LetterModal } from '@/components/LetterModal'
import { PipelineBar } from '@/components/PipelineBar'
import { RightPane } from '@/components/RightPane'
import { ReviewGuide } from '@/components/ReviewGuide'
import { ReportExportButton } from '@/components/ReportExportButton'
import { Welcome } from '@/components/Welcome'
import { useReviewStore } from '@/store/reviewStore'
import { useToast } from '@/store/toastStore'

type MobileTab = 'clause' | 'finding' | 'right'

function Toast() {
  const { message, tone, visible, hide } = useToast()
  if (!message) return null
  return (
    <div
      className={clsx(
        'fixed bottom-14 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-lg px-4 py-2.5 text-[13px] shadow-xl transition-all duration-300',
        tone === 'error' ? 'bg-risk-high text-white' : tone === 'success' ? 'bg-risk-low text-[#04220f]' : 'bg-accent text-white',
        visible ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0',
      )}
      onClick={hide}
    >
      {message}
    </div>
  )
}

function ErrorBanner() {
  const error = useReviewStore((s) => s.error)
  const phase = useReviewStore((s) => s.phase)
  if (!error || phase === 'reviewing') return null
  return (
    <div role="alert" className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-risk-high/40 bg-risk-high/[0.1] px-3 py-2 text-[12.5px] text-risk-high md:mx-6">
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
  const loadSamples = useReviewStore((s) => s.loadSamples)
  const phase = useReviewStore((s) => s.phase)
  const findings = useReviewStore((s) => s.findings)
  const result = useReviewStore((s) => s.result)
  const text = useReviewStore((s) => s.text)
  const [letterOpen, setLetterOpen] = useState(false)
  const [mobileTab, setMobileTab] = useState<MobileTab>('finding')
  const [scriptRequest, setScriptRequest] = useState(0)
  const pendingMobileFocus = useRef<MobileTab | null>(null)

  useEffect(() => {
    void loadSamples()
  }, [loadSamples])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!letterOpen && !event.defaultPrevented && !event.repeat && !event.isComposing && (event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault()
        void useReviewStore.getState().runReview()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [letterOpen])

  useEffect(() => {
    if (phase === 'reviewing') setMobileTab('finding')
    if (!result) setLetterOpen(false)
  }, [phase, result])

  useEffect(() => {
    if (pendingMobileFocus.current !== mobileTab) return
    pendingMobileFocus.current = null
    document.getElementById(`review-panel-${mobileTab}`)?.focus()
  }, [mobileTab])

  const showPanel = (tab: MobileTab) => {
    if (tab !== mobileTab && window.matchMedia('(max-width: 1023px)').matches) pendingMobileFocus.current = tab
    setMobileTab(tab)
  }

  const showWorkspace = phase === 'reviewing' || phase === 'done'

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1560px] flex-col">
      <Header />
      <main id="review-main" tabIndex={-1}>
      <ErrorBanner />
      {!text.trim() && !showWorkspace && <Welcome />}
      <ContractInput />

      {result && (
        <section aria-labelledby="report-title" className="report-summary mx-4 mt-4 rounded-xl border border-[#344157] p-4 md:mx-6 md:px-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#d7bd89]">审查报告 · {result.category_name}</p>
            <h2 id="report-title" role="status" className="mt-1 text-lg font-semibold text-white sm:text-xl">{result.findings.length ? `发现 ${result.findings.length} 处需关注的条款` : '本次未检出明显风险'}</h2>
            <p className="mt-2 text-xs leading-5 text-slate-300">{result.engine_mode === 'llm' ? `AI 复核确认 ${result.llm_stats.verified} 条` : '规则审查结果，未经 AI 复核'} · 结果不构成法律意见</p>
          </div>
          <ReportExportButton result={result} />
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[#344157] pt-4 sm:grid-cols-4">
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
        </section>
      )}
      {phase === 'reviewing' && <PipelineBar />}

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
            onClick={() => setMobileTab(item.key)}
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

      <div className="review-workspace grid gap-3 px-4 py-3 md:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.22fr)_minmax(0,0.9fr)]">
        <div id="review-panel-clause" tabIndex={-1} className={clsx('min-h-0', mobileTab !== 'clause' && 'hidden lg:block')}>
          <ClausePane />
        </div>
        <div id="review-panel-finding" tabIndex={-1} className={clsx('min-h-0', mobileTab !== 'finding' && 'hidden lg:block')}>
          <FindingPane onShowTools={() => { setScriptRequest((count) => count + 1); showPanel('right') }} onShowClause={() => showPanel('clause')} />
        </div>
        <div id="review-panel-right" tabIndex={-1} className={clsx('min-h-0', mobileTab !== 'right' && 'hidden lg:block')}>
          <RightPane key={scriptRequest} onOpenLetter={() => setLetterOpen(true)} />
        </div>
      </div>
      </>}
      {phase === 'done' && <PipelineBar />}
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
