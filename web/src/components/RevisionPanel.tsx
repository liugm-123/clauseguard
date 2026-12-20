import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { CheckCheck, FileSignature, Loader2, Printer, RotateCcw, Sparkles, TriangleAlert, Undo2 } from 'lucide-react'
import { reviseClause, exportContractPdf, type ReviseResult, type RevisionNote } from '@/lib/api'
import { reportError } from '@/lib/telemetry'
import { printHtml } from '@/lib/print'
import { buildBlocks, contractTitle } from '@/lib/contractDoc'
import { sanitizeContractText } from '@/lib/importFile'
import { planRevision, suggestRevision } from '@/lib/revision'
import type { RiskLevel } from '@/lib/types'
import { useReviewStore } from '@/store/reviewStore'
import { useToast } from '@/store/toastStore'

const RISK_LABEL: Record<RiskLevel, string> = { high: '高风险', medium: '中风险', low: '提示' }

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char] ?? char))
}

export function RevisionPanel({ onRerun }: { onRerun: () => void }) {
  const result = useReviewStore((state) => state.result)
  const draft = useReviewStore((state) => state.draft)
  const edits = useReviewStore((state) => state.edits)
  const applyEdit = useReviewStore((state) => state.applyEdit)
  const resetDraft = useReviewStore((state) => state.resetDraft)
  const undoEdit = useReviewStore((state) => state.undoEdit)
  const redoEdit = useReviewStore((state) => state.redoEdit)
  const history = useReviewStore((state) => state.history)
  const future = useReviewStore((state) => state.future)
  const revisionFocus = useReviewStore((state) => state.revisionFocus)
  const showToast = useToast((state) => state.show)

  const clauses = useMemo(() => result?.clauses.filter((clause) => !clause.is_preamble) ?? [], [result])
  const [selected, setSelected] = useState<number | null>(null)
  const [value, setValue] = useState('')
  const [aiPlans, setAiPlans] = useState<Record<number, ReviseResult>>({})
  const [aiLoading, setAiLoading] = useState(false)
  const [aiAvailable, setAiAvailable] = useState(false)
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null)
  const [exporting, setExporting] = useState(false)
  const cancelBatch = useRef(false)

  const activeClause = clauses.find((clause) => clause.index === selected) ?? null
  const activeFinding = result?.findings.find((finding) => finding.clause_index === selected) ?? null
  const suggestion = activeFinding ? suggestRevision(activeFinding) : null
  const plan = activeClause && activeFinding ? planRevision(activeClause.text, activeFinding) : null
  const aiPlan = activeClause ? aiPlans[activeClause.index] : undefined
  const effectiveAfter = aiPlan?.revised || plan?.after || ''
  const effectiveBefore = plan?.before || (activeClause ? activeClause.text.slice(0, 140) : '')
  const focusQuote = revisionFocus && activeClause && revisionFocus.index === activeClause.index ? revisionFocus.quote : ''

  useEffect(() => {
    let cancelled = false
    fetch('/api/health')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { engine?: string } | null) => {
        if (!cancelled) setAiAvailable(data?.engine === 'llm')
      })
      .catch(() => {
        if (!cancelled) setAiAvailable(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (selected !== null) return
    const firstRisk = result?.findings[0]?.clause_index
    setSelected(firstRisk ?? clauses[0]?.index ?? null)
  }, [clauses, result, selected])

  useEffect(() => {
    if (revisionFocus) setSelected(revisionFocus.index)
  }, [revisionFocus])

  useEffect(() => {
    if (!activeClause) return
    setValue(edits[activeClause.index] ?? activeClause.text)
  }, [activeClause, edits])

  const changedCount = clauses.filter((clause) => edits[clause.index] && edits[clause.index] !== clause.text).length
  const riskCount = result?.findings.length ?? 0

  const hasPlaceholder = (value?: string) => Boolean(value && /____|〔|待填|TBD/.test(value))

  const replaceActive = async () => {
    if (!activeClause || !activeFinding || aiLoading) return

    // 有模板：直接替换；没有模板：默认让 AI 生成后立即替换
    if (plan?.replaceable && plan.clause) {
      applyEdit(activeClause.index, plan.clause)
      setValue(plan.clause)
      showToast('已替换该条款并写入修订稿', 'success')
      return
    }

    if (aiPlan?.revised) {
      const edited = value.trim() && value.trim() !== activeClause.text
      if (hasPlaceholder(aiPlan.revised) && !edited) {
        showToast('AI 结果仍含「____」占位符，请先在编辑框补全，再点一次替换', 'info')
        return
      }
      const candidate = edited ? value.trim() : aiPlan.revised
      applyEdit(activeClause.index, candidate)
      setValue(candidate)
      showToast('已用 AI 方案替换该条款', 'success')
      return
    }

    if (!aiAvailable) {
      showToast('这条没有内置模板，且当前未配置模型 Key；请手动编辑后点「保存修改」', 'info')
      return
    }
    if (!window.confirm('这条没有内置模板，将把该条款文本发送至外部模型生成修改方案（不会发送整份合同）。继续吗？')) return

    setAiLoading(true)
    try {
      const data = await reviseClause({
        text: activeClause.text,
        scenario: activeFinding.scenario,
        advice: activeFinding.advice,
        category_name: result?.category_name,
      })
      setAiPlans((previous) => ({ ...previous, [activeClause.index]: data }))
      if (!data.revised) {
        showToast(data.note || '模型未给出可替换文本，请手动改写', 'info')
        return
      }
      if (hasPlaceholder(data.revised)) {
        showToast('AI 结果含「____」占位符，已放入对照区，请补全后再替换', 'info')
        return
      }
      applyEdit(activeClause.index, data.revised)
      setValue(data.revised)
      showToast('已用 AI 方案替换该条款', 'success')
    } catch (error) {
      reportError(error, 'revise')
      showToast(error instanceof Error ? error.message : 'AI 改写失败，请稍后重试', 'error')
    } finally {
      setAiLoading(false)
    }
  }

  const refreshAI = async () => {
    if (!activeClause || !activeFinding || aiLoading) return
    setAiLoading(true)
    try {
      const data = await reviseClause({
        text: activeClause.text,
        scenario: activeFinding.scenario,
        advice: activeFinding.advice,
        category_name: result?.category_name,
        nocache: true,
      })
      setAiPlans((previous) => ({ ...previous, [activeClause.index]: data }))
      showToast(data.revised ? '已换一版 AI 方案，确认后点「一键替换此条」' : '模型这次没有给出可替换文本', data.revised ? 'success' : 'info')
    } catch (error) {
      reportError(error, 'revise-refresh')
      showToast(error instanceof Error ? error.message : 'AI 改写失败，请稍后重试', 'error')
    } finally {
      setAiLoading(false)
    }
  }

  const replaceAllHigh = async () => {
    if (!result) return
    const targets = result.findings.filter((finding) => finding.risk_level === 'high')
    if (!targets.length) return
    if (!window.confirm(`将用内置建议替换 ${targets.length} 条高风险条款，替换后仍可在右侧继续编辑。继续吗？`)) return
    let count = 0
    const pending: Array<{ clause: (typeof clauses)[number]; finding: (typeof targets)[number] }> = []
    for (const finding of targets) {
      const clause = clauses.find((item) => item.index === finding.clause_index)
      if (!clause) continue
      const current = useReviewStore.getState().edits[clause.index]
      if (current && current !== clause.text) continue
      const itemPlan = planRevision(clause.text, finding)
      if (itemPlan.replaceable) {
        applyEdit(clause.index, itemPlan.clause)
        count += 1
      } else {
        pending.push({ clause, finding })
      }
    }

    if (pending.length && aiAvailable) {
      if (!window.confirm(`已用模板替换 ${count} 条；还有 ${pending.length} 条没有模板，将逐条调用 AI 生成（预计 ${pending.length * 8} 秒），继续吗？`)) {
        showToast(`已替换 ${count} 条高风险条款`, count ? 'success' : 'info')
        return
      }
      cancelBatch.current = false
      setBatch({ done: 0, total: pending.length })
      let aiCount = 0
      for (let index = 0; index < pending.length; index += 1) {
        if (cancelBatch.current) break
        const { clause, finding } = pending[index]
        try {
          const data = await reviseClause({
            text: clause.text,
            scenario: finding.scenario,
            advice: finding.advice,
            category_name: result.category_name,
          })
          if (data.revised) {
            applyEdit(clause.index, data.revised)
            setAiPlans((previous) => ({ ...previous, [clause.index]: data }))
            aiCount += 1
          }
        } catch (error) {
          reportError(error, 'revise-batch')
        }
        setBatch({ done: index + 1, total: pending.length })
      }
      setBatch(null)
      count += aiCount
    } else if (pending.length) {
      showToast(`已替换 ${count} 条；另有 ${pending.length} 条需要 AI 或手动改写`, count ? 'success' : 'info')
      return
    }

    showToast(count ? `已替换 ${count} 条高风险条款` : '这些条款暂无可自动替换的建议', count ? 'success' : 'info')
  }

  const downloadPdf = async (includeNotes = false) => {
    if (!draft.trim()) return
    setExporting(true)
    try {
      // 清掉旧会话 / 从 PDF 复制文本里可能残留的原 PDF 页码与页眉，避免进入正式合同
      const cleanDraft = sanitizeContractText(draft)
      const title = contractTitle(cleanDraft, result?.category_name ?? '合同')
      const notes: RevisionNote[] = includeNotes
        ? clauses
          .filter((clause) => edits[clause.index] && edits[clause.index] !== clause.text)
          .map((clause) => ({
            title: clause.title || `第 ${clause.index} 条`,
            before: clause.text,
            after: edits[clause.index] ?? '',
          }))
        : []
      const blob = await exportContractPdf(cleanDraft, title, notes)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${title.replace(/[\\/:*?"<>|]/g, '_')}${includeNotes ? '-含修订说明' : ''}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 2000)
      showToast(includeNotes ? '已下载含修订说明的 PDF' : '已下载正式合同 PDF', 'success')
    } catch (error) {
      reportError(error, 'export-pdf')
      showToast('服务端 PDF 不可用，已切换为浏览器打印', 'info')
      exportFormal(includeNotes)
    } finally {
      setExporting(false)
    }
  }

  const exportFormal = (includeNotes: boolean) => {
    const cleanDraft = sanitizeContractText(draft)
    const blocks = buildBlocks(cleanDraft, null)
    const title = contractTitle(cleanDraft, result?.category_name ?? '合同')
    const bodyHtml = blocks.map((block) => {
      const bodyText = block.title && block.text.startsWith(block.title)
        ? block.text.slice(block.title.length).trimStart()
        : block.text
      const body = escapeHtml(bodyText).replace(/\n/g, '<br />')
      if (block.isPreamble) return `<div class="preamble"><p>${body}</p></div>`
      return `<section class="article">${block.title ? `<h2>${escapeHtml(block.title)}</h2>` : ''}<p>${body}</p></section>`
    }).join('')

    const notes = includeNotes && changedCount > 0
      ? `<section class="notes"><h2>附：主要修订说明</h2>${clauses
        .filter((clause) => edits[clause.index] && edits[clause.index] !== clause.text)
        .map((clause) => `<div class="note"><h3>${escapeHtml(clause.title || `第 ${clause.index} 条`)}</h3><p><strong>原文：</strong>${escapeHtml(clause.text)}</p><p><strong>修订后：</strong>${escapeHtml(edits[clause.index] ?? '')}</p></div>`)
        .join('')}</section>`
      : ''

    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title>
      <style>
        @page { size: A4; margin: 22mm 20mm; }
        * { box-sizing: border-box; }
        body { margin: 0; color: #1c1c1c; font-family: "Source Han Serif SC", "Songti SC", SimSun, serif; font-size: 11.5pt; line-height: 1.95; }
        h1 { margin: 0 0 10mm; text-align: center; font-size: 20pt; letter-spacing: .18em; font-weight: 700; }
        .meta { text-align: right; font-size: 9.5pt; color: #555; text-indent: 0; margin-bottom: 6mm; }
        h2 { margin: 7mm 0 2mm; font-size: 12.5pt; font-weight: 700; }
        p { margin: 0 0 2mm; text-align: justify; text-indent: 2em; }
        .preamble p { text-indent: 0; }
        .article p { text-indent: 2em; }
        .signature { margin-top: 16mm; display: grid; gap: 7mm; }
        .signature div { display: flex; justify-content: space-between; gap: 10mm; }
        .signature span { flex: 1; }
        .signature .line { border-bottom: 1px solid #555; display: inline-block; min-width: 52mm; }
        .notes { margin-top: 12mm; border-top: 1px dashed #999; padding-top: 6mm; page-break-before: always; }
        .note { margin-bottom: 6mm; }
        .note h3 { margin: 0 0 1mm; font-size: 11pt; }
        .note p { text-indent: 0; font-size: 10pt; }
        @media print { .toolbar { display: none; } }
      </style></head><body>
      <h1>${escapeHtml(title)}</h1>
      <p class="meta">合同编号：____________　　签订地点：____________</p>
      ${bodyHtml}
      <div class="signature">
        <div><span>甲方（盖章）：<span class="line"></span></span><span>日期：<span class="line" style="min-width:30mm"></span></span></div>
        <div><span>乙方（签字）：<span class="line"></span></span><span>日期：<span class="line" style="min-width:30mm"></span></span></div>
        <div><span>签订地点：<span class="line"></span></span></div>
      </div>
      ${notes}
      </body></html>`

    if (!printHtml(html)) {
      showToast('无法打开打印视图，请检查浏览器设置后重试', 'error')
    }
  }

  if (!result) {
    return (
      <div className="panel view-enter p-8 text-center">
        <p className="text-sm text-slate-300">先完成一次审查，才能获得逐条修改建议。</p>
        <button type="button" className="btn-primary mt-4" onClick={onRerun}>开始审查</button>
      </div>
    )
  }

  const isEdited = Boolean(activeClause && edits[activeClause.index] && edits[activeClause.index] !== activeClause.text)
  const appendSuggestion = () => {
    if (!suggestion?.text) return
    setValue((current) => `${current.trimEnd()}\n${suggestion.text}`)
  }
  const restoreActive = () => {
    if (!activeClause) return
    applyEdit(activeClause.index, activeClause.text)
    setValue(activeClause.text)
    showToast('已恢复该条款原文', 'info')
  }

  return (
    <section className="revision-view view-enter">
      <div className="revision-head">
        <div>
          <p className="text-[11px] font-semibold tracking-[.16em] text-[#d7bd89]">合同修订</p>
          <h2 className="editorial-title mt-1 text-2xl font-semibold text-white">改到可以直接发出去</h2>
          <p className="mt-1 text-xs leading-5 text-slate-400">
            共 {clauses.length} 条 · 需关注 {riskCount} 处 · 已修改 {changedCount} 条
          </p>
        </div>
        <div className="revision-actions flex flex-wrap items-center gap-2">
          {batch && (
            <span className="inline-flex items-center gap-2 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-[11px] text-slate-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              AI 改写 {batch.done}/{batch.total}
              <button type="button" className="underline underline-offset-2" onClick={() => { cancelBatch.current = true }}>停止</button>
            </span>
          )}
          <button type="button" className="btn-ghost min-h-10 text-xs" onClick={() => {
            resetDraft()
            showToast('已恢复到审查时的原文', 'info')
          }} disabled={!changedCount}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> 重置修改
          </button>
          <button type="button" className="btn-ghost min-h-10 text-xs" onClick={undoEdit} disabled={!history.length}>
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> 撤销上一步
          </button>
          <button type="button" className="btn-ghost min-h-10 text-xs" onClick={redoEdit} disabled={!future.length}>
            <Undo2 className="h-3.5 w-3.5 -scale-x-100" aria-hidden="true" /> 重做
          </button>
          <button type="button" className="btn-ghost min-h-10 text-xs" onClick={() => void replaceAllHigh()} disabled={!riskCount || Boolean(batch)}>
            <Sparkles className="h-3.5 w-3.5 text-[#e6cfa1]" aria-hidden="true" /> 一键替换高风险
          </button>
          <button type="button" className="btn-ghost min-h-10 text-xs" onClick={onRerun}>
            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" /> 用修订稿重新审查
          </button>
          <button type="button" className="btn-primary min-h-10 text-xs" onClick={() => void downloadPdf()} disabled={exporting}>
            {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <FileSignature className="h-3.5 w-3.5" aria-hidden="true" />}
            {exporting ? '生成 PDF…' : '下载正式合同 PDF'}
          </button>
          <button type="button" className="btn-ghost min-h-10 text-xs" onClick={() => void downloadPdf(true)} disabled={exporting || !changedCount}>
            <Printer className="h-3.5 w-3.5" aria-hidden="true" /> 含修订说明 PDF
          </button>
        </div>
      </div>

      <div className="revision-grid">
        <div className="revision-list scroll-area">
          {clauses.map((clause) => {
            const finding = result.findings.find((item) => item.clause_index === clause.index)
            const edited = Boolean(edits[clause.index] && edits[clause.index] !== clause.text)
            return (
              <button
                key={clause.index}
                type="button"
                className={clsx('revision-item', selected === clause.index && 'revision-item-active')}
                onClick={() => setSelected(clause.index)}
                aria-pressed={selected === clause.index}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-[13px] font-medium text-slate-100">{clause.title || `第 ${clause.index} 条`}</span>
                  {finding && <span className={`chip shrink-0 ${finding.risk_level === 'high' ? 'border-risk-high/40 text-risk-high' : finding.risk_level === 'medium' ? 'border-risk-medium/40 text-risk-medium' : 'border-risk-low/40 text-risk-low'}`}>{RISK_LABEL[finding.risk_level]}</span>}
                </span>
                <span className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                  {edited ? <span className="text-emerald-400">已修改</span> : <span>未修改</span>}
                  {finding && <span className="truncate">{finding.scenario}</span>}
                </span>
              </button>
            )
          })}
        </div>

        <div className="revision-editor">
          {activeClause ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-white">{activeClause.title || `第 ${activeClause.index} 条`}</h3>
                  {activeFinding && (
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-400">
                      <TriangleAlert className="h-3.5 w-3.5 text-risk-medium" aria-hidden="true" />
                      {RISK_LABEL[activeFinding.risk_level]} · {activeFinding.scenario}
                    </p>
                  )}
                </div>
                {activeFinding && (
                  <span className={clsx('revision-state', isEdited ? 'revision-state-on' : 'revision-state-ready', aiPlan?.revised && !isEdited && 'revision-state-ai')}>
                    {isEdited ? '已替换' : aiPlan?.revised ? 'AI 方案' : plan?.replaceable ? '可一键替换' : aiAvailable ? '可由 AI 改写' : '需人工改写'}
                  </span>
                )}
              </div>

              {activeFinding && (
                <div className="revision-plan">
                  <p className="revision-plan-label">修改方案</p>
                  {focusQuote && <p className="revision-quote">来自纸面批注的选区：{focusQuote}</p>}
                  {effectiveAfter ? (
                    <div className="revision-compare">
                      <div className="revision-side revision-side-before">
                        <span>原文</span>
                        <p>{effectiveBefore}</p>
                      </div>
                      <span className="revision-arrow" aria-hidden="true">→</span>
                      <div className="revision-side revision-side-after">
                        <span>{aiPlan?.revised ? 'AI 建议' : '建议'}</span>
                        <p>{effectiveAfter}</p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs leading-6 text-slate-400">
                      {aiAvailable ? '这条没有内置模板。点击「一键替换此条」将由 AI 生成修改方案并直接替换。' : '该风险暂无固定句式，可参考下面的说明自行改写。'}
                    </p>
                  )}
                  <p className="mt-2.5 text-xs leading-6 text-slate-300">{aiPlan?.note || suggestion?.note || activeFinding.advice}</p>
                  {aiPlan && (
                    <p className="mt-1 text-[11px] leading-5 text-slate-500">
                      AI 用时 {((aiPlan.elapsed_ms ?? 0) / 1000).toFixed(1)}s
                      {aiPlan.usage ? ` · ${(aiPlan.usage.prompt_tokens ?? 0) + (aiPlan.usage.completion_tokens ?? 0)} tokens` : ''}
                      {aiPlan.cached ? ' · 来自缓存' : ''}
                    </p>
                  )}
                  {aiPlan?.revised && hasPlaceholder(aiPlan.revised) && (
                    <p className="mt-2 rounded-md border border-risk-medium/40 bg-risk-medium/[0.08] px-2 py-1.5 text-[11px] leading-5 text-risk-medium">
                      这份 AI 结果含「____」占位符，请先在下方编辑框补全，再点「一键替换此条」。
                    </p>
                  )}
                  {activeFinding.citations.length > 0 && (
                    <p className="mt-1 text-[11px] leading-5 text-slate-500">
                      依据：{activeFinding.citations.map((citation) => `${citation.law_name} ${citation.article}`).join('；')}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className="btn-primary min-h-10 text-xs" onClick={() => void replaceActive()} disabled={aiLoading || !activeFinding}>
                      {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                      {aiLoading ? 'AI 生成中…' : '一键替换此条'}
                    </button>
                    {aiPlan && (
                      <button type="button" className="btn-ghost min-h-10 text-xs" onClick={() => void refreshAI()} disabled={aiLoading}>
                        换一版
                      </button>
                    )}
                    {suggestion?.text && plan?.replaceable && (
                      <button type="button" className="btn-ghost min-h-10 text-xs" onClick={appendSuggestion}>只追加建议</button>
                    )}
                    {isEdited && (
                      <button type="button" className="btn-ghost min-h-10 text-xs" onClick={restoreActive}>恢复原文</button>
                    )}
                  </div>
                  {!aiAvailable && !plan?.replaceable && (
                    <p className="mt-2 text-[11px] leading-5 text-slate-500">
                      这条没有内置模板，且当前未配置模型 Key；可以先在下方手动改写，或配置 <code className="text-slate-400">CLAUSEGUARD_API_KEY</code> 后由 AI 生成。
                    </p>
                  )}
                </div>
              )}

              <label htmlFor="revision-text" className="mt-4 block text-xs font-medium text-slate-300">条款文本（可直接编辑）</label>
              <textarea
                id="revision-text"
                className="revision-textarea scroll-area"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                spellCheck={false}
              />

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500">修改只写入修订稿，不会立刻覆盖原文与审查结果。</p>
                <div className="flex gap-2">
                  <button type="button" className="btn-ghost min-h-10 text-xs" onClick={restoreActive}>恢复本条原文</button>
                  <button type="button" className="btn-primary min-h-10 text-xs" onClick={() => {
                    applyEdit(activeClause.index, value.trim())
                    showToast('已写入修订稿', 'success')
                  }} disabled={!value.trim()}>保存修改</button>
                </div>
              </div>
            </>
          ) : (
            <p className="p-6 text-sm text-slate-400">右侧选择一条条款开始修订。</p>
          )}
        </div>
      </div>
    </section>
  )
}
