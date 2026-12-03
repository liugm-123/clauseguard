import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { AlertTriangle, ScrollText } from 'lucide-react'
import { useReviewStore } from '@/store/reviewStore'
import type { Clause, Finding } from '@/lib/types'
import { RiskPill } from './RiskTag'

type TextRange = { start: number; end: number }

function highlightMatches(text: string, matches: TextRange[], start = 0, end = text.length) {
  let cursor = start
  const marks = matches.filter((match) => match.start < end && match.end > start).map((match) => {
    const from = Math.max(start, match.start)
    const to = Math.min(end, match.end)
    const before = text.slice(cursor, from)
    cursor = to
    return (
      <Fragment key={from}>
        {before}
        <mark className="rounded-sm bg-sky-300/20 text-inherit">{text.slice(from, to)}</mark>
      </Fragment>
    )
  })
  return <>{marks}{text.slice(cursor, end)}</>
}

function highlight(text: string, quote: string, matches: TextRange[] = []) {
  const render = (start = 0, end = text.length) => matches.length ? highlightMatches(text, matches, start, end) : text.slice(start, end)
  const q = quote?.replace(/\s+/g, '')
  if (!q || q.length < 4) return render()
  const compact = text.replace(/\s+/g, '')
  const at = compact.indexOf(q)
  if (at < 0) return render()
  // 在去空白坐标上定位，再映射回原文（合同里换行较多，不能直接 indexOf）
  let cursor = 0
  let originalStart = -1
  let originalEnd = -1
  for (let i = 0; i < text.length; i += 1) {
    if (/\s/.test(text[i])) continue
    if (cursor === at && originalStart < 0) originalStart = i
    if (cursor === at + q.length - 1) {
      originalEnd = i + 1
      break
    }
    cursor += 1
  }
  if (originalStart < 0 || originalEnd < 0) return render()
  return (
    <>
      {render(0, originalStart)}
      <mark className="evidence">{render(originalStart, originalEnd)}</mark>
      {render(originalEnd)}
    </>
  )
}

function ClauseCard({
  clause,
  finding,
  active,
  matches,
  pinned,
  onSelect,
}: {
  clause: Clause
  finding?: Finding
  active: boolean
  matches?: TextRange[]
  pinned: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      data-active-clause={active || undefined}
      onClick={onSelect}
      disabled={!finding}
      className={clsx(
        'w-full rounded-md border-l-2 px-3 py-2.5 text-left text-base leading-[1.85] transition-colors',
        finding ? 'cursor-pointer' : 'cursor-default',
        finding ? `clause-${finding.risk_level}` : 'border-l-transparent',
        active ? 'ring-1 ring-accent/70 bg-white/[0.04]' : 'hover:bg-white/[0.03]',
      )}
    >
      {pinned && <span className="mb-1 block text-[11.5px] text-slate-400">定位原文 · 不匹配当前关键词</span>}
      <span className="whitespace-pre-wrap break-words text-slate-200">
        {highlight(clause.text, active ? finding?.evidence_quote ?? '' : '', matches)}
      </span>
      {finding && (
        <span className="mt-1.5 flex flex-wrap items-center gap-2">
          <RiskPill level={finding.risk_level}>
            {finding.risk_level_name} · {finding.scenario}
          </RiskPill>
          {finding.llm_verified && (
            <span className="text-[10.5px] text-risk-low/80">LLM 复核 ✓</span>
          )}
        </span>
      )}
    </button>
  )
}

export function ClausePane({ locateRequest, onShowFinding }: { locateRequest: number; onShowFinding: () => void }) {
  const result = useReviewStore((s) => s.result)
  const clauses = useReviewStore((s) => s.clauses)
  const findings = useReviewStore((s) => s.findings)
  const selected = useReviewStore((s) => s.selected)
  const select = useReviewStore((s) => s.select)
  const phase = useReviewStore((s) => s.phase)
  const [query, setQuery] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)
  const scrollArea = useRef<HTMLDivElement>(null)
  const keyword = query.trim()

  const byIndex = useMemo(() => {
    const map = new Map<number, Finding>()
    findings.forEach((f) => map.set(f.clause_index, f))
    return map
  }, [findings])

  const search = useMemo(() => {
    if (!keyword) return null
    const pattern = new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    const matchesByIndex = new Map<number, TextRange[]>()
    const matchedClauses = clauses.filter((clause) => {
      const matches = Array.from(clause.text.matchAll(pattern), (match) => ({
        start: match.index,
        end: match.index + match[0].length,
      }))
      if (!matches.length) return false
      matchesByIndex.set(clause.index, matches)
      return true
    })
    return { matchesByIndex, matchedClauses }
  }, [clauses, keyword])

  const activeFinding = selected != null ? byIndex.get(selected) : undefined
  const activeClause = selected != null ? clauses.find((clause) => clause.index === selected) : undefined
  const pinnedClause = activeClause && search && !search.matchesByIndex.has(activeClause.index) ? activeClause : undefined
  const visibleClauses = search ? (pinnedClause ? [pinnedClause, ...search.matchedClauses] : search.matchedClauses) : clauses

  useEffect(() => {
    if (scrollArea.current) scrollArea.current.scrollTop = 0
  }, [keyword])

  useEffect(() => {
    if (!activeClause) return
    const frame = requestAnimationFrame(() => {
      const card = scrollArea.current?.querySelector('[data-active-clause]')
      const target = card?.querySelector('mark.evidence') ?? card
      target?.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [activeClause, locateRequest])

  const clearQuery = () => {
    setQuery('')
    searchInput.current?.focus()
  }

  return (
    <section className="panel flex min-h-0 flex-col">
      <div className="panel-head">
        <span className="flex items-center gap-1.5">
          <ScrollText className="h-3.5 w-3.5 text-slate-400" />
          合同原文
        </span>
        <div className="flex items-center gap-2">
          {result && (
            <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] text-accent-soft">
              {result.category_name}
            </span>
          )}
          <span className="text-[11px] text-slate-500">{clauses.length} 条</span>
        </div>
      </div>

      {result && (
        <div
          className={clsx(
            'mx-3 mt-2 rounded-lg px-3 py-2 text-[12.5px] font-medium',
            result.verdict_level === 'high' && 'bg-risk-high/[0.13] text-risk-high',
            result.verdict_level === 'medium' && 'bg-risk-medium/[0.12] text-risk-medium',
            result.verdict_level === 'low' && 'bg-risk-low/[0.12] text-risk-low',
          )}
        >
          <AlertTriangle className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
          {result.verdict}
        </div>
      )}

      {clauses.length > 0 && (
        <div role="search" aria-label="合同原文" className="shrink-0 border-b border-[#344157] px-3 py-2.5">
          <div className="flex items-center gap-2">
            <input
              ref={searchInput}
              type="text"
              aria-label="查找原文关键词"
              className="min-h-9 min-w-0 flex-1 rounded-md border border-[#425168] bg-[#182232] px-2.5 text-[13px] text-slate-100 placeholder:text-slate-400"
              placeholder="查找原文关键词"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.nativeEvent.isComposing && query) {
                  event.preventDefault()
                  clearQuery()
                }
              }}
            />
            <button
              type="button"
              disabled={!query}
              onClick={clearQuery}
              className="min-h-9 shrink-0 rounded-md border border-[#425168] px-2.5 text-xs text-slate-200 hover:border-slate-400 disabled:opacity-50 disabled:hover:border-[#425168]"
            >
              清除
            </button>
          </div>
          <p role="status" className={clsx('text-[11.5px] text-slate-400', search && 'mt-1.5')}>
            {search && (search.matchedClauses.length ? `匹配 ${search.matchedClauses.length} 条原文` : '未找到匹配的原文')}
          </p>
        </div>
      )}

      {activeFinding && (
        <div className="border-b border-[#344157] px-3 py-2 lg:hidden">
          <button type="button" className="btn-ghost min-h-11" aria-controls="review-panel-finding" onClick={onShowFinding}>查看对应风险说明</button>
        </div>
      )}

      <div ref={scrollArea} className="scroll-area min-h-0 flex-1 space-y-1.5 p-3">
        {clauses.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <ScrollText className="h-8 w-8 text-slate-700" />
            <p className="text-[12.5px] leading-relaxed text-slate-500">
              {phase === 'reviewing' ? '正在解析合同条款…' : '载入合同并开始审查后，这里会逐条展示原文与风险热区'}
            </p>
          </div>
        )}
        {visibleClauses.map((clause) => {
          const finding = byIndex.get(clause.index)
          return (
            <ClauseCard
              key={clause.index}
              clause={clause}
              finding={finding}
              active={selected === clause.index}
              matches={search?.matchesByIndex.get(clause.index)}
              pinned={clause === pinnedClause}
              onSelect={() => select(finding && selected !== clause.index ? clause.index : null)}
            />
          )
        })}
        {activeFinding?.evidence_quote && (
          <div className="mt-2 rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5 text-[11.5px] leading-relaxed text-slate-400">
            <span className="text-slate-300">对应合同原文：</span>
            <span className="text-[#ffe9a8]">{activeFinding.evidence_quote}</span>
          </div>
        )}
      </div>
    </section>
  )
}

export { highlight }
