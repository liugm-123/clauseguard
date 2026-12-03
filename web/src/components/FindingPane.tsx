import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { BookOpen, Braces, Check, ShieldAlert, Sparkles } from 'lucide-react'
import { useReviewStore } from '@/store/reviewStore'
import type { Finding, RiskLevel } from '@/lib/types'
import { RiskDot } from './RiskTag'

type RiskFilter = 'all' | RiskLevel

const riskFilters: { value: RiskFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'high', label: '高风险' },
  { value: 'medium', label: '中风险' },
  { value: 'low', label: '低风险（提示）' },
]

const riskOrder: Record<RiskLevel, number> = { high: 0, medium: 1, low: 2 }

function FindingCard({
  finding,
  active,
  visibleOnMobile,
  onSelect,
  onShowTools,
  completed,
  checked,
  onToggleChecked,
}: {
  finding: Finding
  active: boolean
  visibleOnMobile: boolean
  onSelect: () => void
  onShowTools: () => void
  completed: boolean
  checked: boolean
  onToggleChecked: () => void
}) {
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!active) return
    const frame = requestAnimationFrame(() => {
      const card = ref.current
      if (card?.getClientRects().length) card.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [active, visibleOnMobile])

  return (
    <article
      ref={ref}
      className={clsx(
        'w-full rounded-lg border p-4 text-left transition-colors',
        active
          ? 'border-[#7893b9] bg-[#22334a]'
          : 'border-[#344157] bg-[#1b2738]',
      )}
    >
      <div className="flex items-start gap-2">
        <RiskDot level={finding.risk_level} className="mt-1.5" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 break-words">
            <span className="min-w-0 text-base font-semibold leading-snug text-slate-100">
              {finding.clause_title}
            </span>
            <span className="text-[11.5px] text-slate-400">· {finding.scenario}</span>
            {finding.llm_verified && (
              <span className="rounded bg-risk-low/15 px-1.5 py-[1px] text-[10px] text-risk-low">AI 已复核</span>
            )}
            {finding.provisional && !finding.llm_verified && (
              <span className="rounded bg-risk-medium/15 px-1.5 py-[1px] text-[10px] text-risk-medium">
                初筛结果
              </span>
            )}
            <span className="shrink-0 text-xs text-slate-300">{finding.risk_level_name}</span>
          </div>

          <p className="mt-3 text-xs font-semibold text-slate-400">合同摘录</p>
          <blockquote className="mt-1 whitespace-pre-wrap break-words border-l-2 border-[#b69b67] pl-3 text-base leading-relaxed text-slate-200">{finding.evidence_quote || finding.clause_excerpt}</blockquote>
          <p className="mt-3 text-xs font-semibold text-slate-400">风险说明</p>
          <p className="mt-1 break-words text-base leading-relaxed text-slate-200">{finding.advice}</p>

          <details className="mt-3 border-t border-white/10 py-2.5">
            <summary className="cursor-pointer text-xs font-semibold text-sky-200">相关法律资料 · {finding.citations.length} 条</summary>
            <p className="my-2 text-xs leading-5 text-slate-300">以下为检索到的相关资料，不等同于对本条款效力的认定。</p>
            {finding.citations.map((citation) => (
              <div
                key={citation.law_id}
                className="mb-2 rounded-md border-l-2 border-accent bg-white/[0.03] px-2.5 py-1.5"
              >
                <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-accent-soft">
                  <BookOpen className="h-3 w-3" />
                  {citation.law_name} {citation.article}
                </div>
                <p className="mt-1 break-words text-xs leading-relaxed text-slate-300">{citation.text}</p>
                {citation.matched_keywords.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {citation.matched_keywords.slice(0, 4).map((keyword) => (
                      <span key={keyword} className="rounded bg-white/[0.06] px-1.5 py-[1px] text-[10px] text-slate-400">
                        {keyword}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </details>

          {finding.extra_checks.length > 0 && (
            <div className="mt-2 space-y-1">
              {finding.extra_checks.map((check, i) => (
                <div key={i} className="flex gap-1.5 text-[11.5px] leading-relaxed text-risk-medium">
                  <Braces className="mt-[2px] h-3 w-3 shrink-0" />
                  <span>{check}</span>
                </div>
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-ghost min-h-9" aria-pressed={active} onClick={onSelect}>定位原文</button>
            {completed && <button type="button" className="btn-ghost min-h-9" onClick={onShowTools}>查看协商话术</button>}
            {completed && <button type="button" aria-label="已核对该条款" aria-pressed={checked} className={clsx('btn-ghost min-h-9', checked && 'border-risk-low/50 text-risk-low')} onClick={onToggleChecked}>
              {checked && <Check className="h-3.5 w-3.5" aria-hidden="true" />}{checked ? '已核对' : '标记已核对'}
            </button>}
          </div>
        </div>
      </div>
    </article>
  )
}

export function FindingPane({ onShowTools, onShowClause, visibleOnMobile }: { onShowTools: () => void; onShowClause: () => void; visibleOnMobile: boolean }) {
  const findings = useReviewStore((s) => s.findings)
  const result = useReviewStore((s) => s.result)
  const selected = useReviewStore((s) => s.selected)
  const select = useReviewStore((s) => s.select)
  const phase = useReviewStore((s) => s.phase)
  const streaming = useReviewStore((s) => s.streaming)
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all')
  const [checkedClauses, setCheckedClauses] = useState<Set<number>>(() => new Set())
  const [uncheckedOnly, setUncheckedOnly] = useState(false)
  const uncheckedToggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (phase === 'reviewing') setRiskFilter('all')
  }, [phase])

  useEffect(() => {
    setCheckedClauses(new Set())
    setUncheckedOnly(false)
  }, [result])

  const toggleChecked = (index: number) => {
    if (uncheckedOnly && !checkedClauses.has(index)) uncheckedToggle.current?.focus({ preventScroll: true })
    setCheckedClauses((previous) => {
      const next = new Set(previous)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  const visibleFindings = findings
    .filter((finding) => riskFilter === 'all' || finding.risk_level === riskFilter)
    .filter((finding) => !uncheckedOnly || !checkedClauses.has(finding.clause_index))
    .sort((a, b) => riskOrder[a.risk_level] - riskOrder[b.risk_level])
  const filterEmpty = findings.length > 0 && visibleFindings.length === 0
  const selectionFiltered = findings.some((finding) => finding.clause_index === selected)
    && !visibleFindings.some((finding) => finding.clause_index === selected)

  return (
    <section className="panel flex min-h-0 flex-col">
      <div className="panel-head">
        <span className="flex items-center gap-1.5">
          <ShieldAlert className="h-3.5 w-3.5 text-risk-medium" />
          风险核对清单
        </span>
        <div className="flex items-center gap-2">
          {result && (
            <span
              className={clsx(
                'rounded px-2 py-0.5 text-[10.5px]',
                result.engine_mode === 'llm'
                  ? 'bg-risk-low/15 text-risk-low'
                  : 'bg-risk-medium/15 text-risk-medium',
              )}
              title={result.notes.join('；')}
            >
              {result.engine_mode === 'llm' ? '含 AI 复核' : '规则结果'}
            </span>
          )}
          {(result || findings.length > 0) && (
            <span className="text-[11px] tabular-nums text-slate-400">
              {riskFilter === 'all' && !uncheckedOnly ? `${findings.length} 处` : `${visibleFindings.length} / ${findings.length} 处`}
            </span>
          )}
        </div>
      </div>

      {findings.length > 0 && (
        <div role="group" aria-label="按风险等级筛选" className="flex flex-wrap gap-1 px-3 pt-2">
          {riskFilters.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={riskFilter === value}
              className={clsx('btn-ghost min-h-9 px-2.5', riskFilter === value && 'border-accent/60 bg-accent/10 text-white')}
              onClick={() => setRiskFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {result && findings.length > 0 && (
        <div className="mx-3 mt-3 flex flex-wrap items-center justify-between gap-2 border-y border-[#344157] py-2">
          <p className="text-xs leading-5 text-slate-300" aria-live="polite">人工核对 <strong className="tabular-nums text-white">{checkedClauses.size} / {findings.length}</strong> · 不影响风险等级</p>
          <button ref={uncheckedToggle} type="button" aria-pressed={uncheckedOnly} className={clsx('btn-ghost min-h-9', uncheckedOnly && 'border-accent/60 bg-accent/10 text-white')} onClick={() => setUncheckedOnly(!uncheckedOnly)}>只看未核对</button>
        </div>
      )}

      {result?.injection.detected && (
        <div className="mx-3 mt-2 rounded-lg border border-risk-high/40 bg-risk-high/[0.1] px-3 py-2 text-[11.5px] leading-relaxed text-risk-high">
          <Sparkles className="mr-1 inline h-3 w-3" />
          检测到合同文本中包含疑似针对 AI 的指令（{result.injection.hits.join('、')}），已按「数据而非指令」隔离处理。
        </div>
      )}

      <div className="scroll-area min-h-0 flex-1 space-y-2 p-3">
        {selectionFiltered && !filterEmpty && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#344157] pb-2 text-xs text-slate-300">
            <span>定位的条款不在当前筛选结果中</span>
            <button type="button" className="btn-ghost min-h-9" onClick={() => { setRiskFilter('all'); setUncheckedOnly(false) }}>清除筛选</button>
          </div>
        )}
        {visibleFindings.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            {filterEmpty ? (
              <>
                <ShieldAlert className="h-8 w-8 text-slate-700" aria-hidden="true" />
                <p role="status" className="text-[12.5px] text-slate-500">
                  {streaming ? '目前没有符合筛选条件的条款，审查仍在进行' : '没有符合筛选条件的条款'}
                </p>
                <button type="button" className="btn-ghost min-h-9" onClick={() => { setRiskFilter('all'); setUncheckedOnly(false) }}>清除筛选</button>
              </>
            ) : streaming ? (
              <>
                <div aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
                <p role="status" className="text-[12.5px] text-slate-500">正在逐条复核条款…</p>
              </>
            ) : (
              <>
                <ShieldAlert className="h-8 w-8 text-slate-700" aria-hidden="true" />
                <p role="status" className="text-[12.5px] leading-relaxed text-slate-500">
                  {phase === 'done' ? '未发现明显风险条款，仍建议逐条核对' : '审查完成后，风险条款与法条依据会出现在这里'}
                </p>
              </>
            )}
          </div>
        )}
        {visibleFindings.map((finding) => (
          <FindingCard
            key={finding.clause_index}
            finding={finding}
            active={selected === finding.clause_index}
            visibleOnMobile={visibleOnMobile}
            completed={phase === 'done'}
            checked={checkedClauses.has(finding.clause_index)}
            onToggleChecked={() => toggleChecked(finding.clause_index)}
            onSelect={() => { select(finding.clause_index); onShowClause() }}
            onShowTools={() => { select(finding.clause_index); onShowTools() }}
          />
        ))}
      </div>
    </section>
  )
}
