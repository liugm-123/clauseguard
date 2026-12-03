import { useState } from 'react'
import { Download, FileText, Printer } from 'lucide-react'
import type { ReviewResult } from '@/lib/types'

export interface ReportExportButtonProps {
  result: Pick<ReviewResult, 'clauses' | 'findings' | 'engine_mode'> | null
}

const summaryDisclaimer = '本摘要仅含汇总统计，不构成法律意见。未检出明显风险不代表合同一定安全。'

function summarize({ clauses, findings, engine_mode }: NonNullable<ReportExportButtonProps['result']>) {
  const counts = { high: 0, medium: 0, low: 0 }
  let verified = 0
  for (const { risk_level, llm_verified } of findings) {
    if (risk_level === 'high' || risk_level === 'medium' || risk_level === 'low') counts[risk_level] += 1
    if (llm_verified === true) verified += 1
  }

  return {
    overview: [
      ['审查方式', engine_mode === 'llm' ? '含 AI 复核' : '规则审查'],
      ['已检查条款（不含合同开头）', clauses.filter((clause) => !clause.is_preamble).length],
      ['需关注条款', findings.length],
    ],
    risks: [
      ['高风险', counts.high],
      ['中风险', counts.medium],
      ['低风险（提示）', counts.low],
      ['AI 已复核确认', verified],
    ],
  } as const
}

function buildSummary(result: NonNullable<ReportExportButtonProps['result']>) {
  const { overview, risks } = summarize(result)
  const lines = [...overview, ...risks].map(([label, value]) => `${label}：${value}`)
  return ['ClauseGuard 合同审查脱敏摘要', '', ...lines, '', summaryDisclaimer].join('\r\n')
}

function preparePrintReport(doc: Document, { overview, risks }: ReturnType<typeof summarize>) {
  const text = <K extends keyof HTMLElementTagNameMap>(tag: K, value: string) => {
    const element = doc.createElement(tag)
    element.textContent = value
    return element
  }

  doc.documentElement.lang = 'zh-CN'
  doc.title = 'ClauseGuard 合同审查摘要'
  const style = text('style', `
    @page { size: A4 portrait; margin: 18mm; }
    body { margin: 0; color: #182230; font: 11pt/1.65 "Microsoft YaHei", "PingFang SC", sans-serif; }
    main { box-sizing: border-box; max-width: 210mm; margin: 0 auto; padding: 18mm; }
    header { border-bottom: 2px solid currentColor; padding-bottom: 6mm; }
    header p, footer p { margin: 0; }
    h1 { margin: 2mm 0; font-size: 23pt; }
    h2 { margin: 0 0 2mm; font-size: 13pt; }
    section, footer { margin-top: 8mm; break-inside: avoid; }
    dl { margin: 0; }
    dl div { display: grid; grid-template-columns: 1fr auto; gap: 6mm; padding: 2mm 0; border-bottom: 1px solid #bdc5cf; }
    dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
    footer { border-top: 1px solid currentColor; padding-top: 4mm; font-size: 10pt; }
    button { margin-top: 8mm; padding: 2mm 4mm; font: inherit; }
    @media screen and (max-width: 600px) { main { padding: 6mm; } }
    @media print { main { max-width: none; padding: 0; } button { display: none; } }
  `)
  doc.head.append(style)

  const section = (heading: string, rows: readonly (readonly [string, string | number])[]) => {
    const block = doc.createElement('section')
    const list = doc.createElement('dl')
    for (const [label, value] of rows) {
      const row = doc.createElement('div')
      row.append(text('dt', label), text('dd', String(value)))
      list.append(row)
    }
    block.append(text('h2', heading), list)
    return block
  }

  const main = doc.createElement('main')
  const header = doc.createElement('header')
  const generatedAt = new Date()
  const timestamp = text('time', generatedAt.toLocaleString('zh-CN', { hour12: false }))
  timestamp.dateTime = generatedAt.toISOString()
  const date = text('p', '摘要生成时间：')
  date.append(timestamp)
  header.append(text('p', 'ClauseGuard · 脱敏报告'), text('h1', '合同审查摘要'), date)
  const footer = doc.createElement('footer')
  footer.append(text('h2', '使用说明'), text('p', summaryDisclaimer))
  const printButton = text('button', '打印 / 另存为 PDF')
  printButton.type = 'button'
  main.append(header, section('审查概况', overview), section('风险分布与复核', risks), footer, printButton)
  doc.body.replaceChildren(main)
  return printButton
}

function prepareFullReport(doc: Document, result: NonNullable<ReportExportButtonProps['result']>) {
  const { overview, risks } = summarize(result)
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, value: string) => {
    const element = doc.createElement(tag)
    element.textContent = value
    return element
  }

  doc.documentElement.lang = 'zh-CN'
  doc.title = 'ClauseGuard 完整审查报告'
  const style = make('style', `
    @page { size: A4 portrait; margin: 16mm; }
    body { margin: 0; color: #182230; font: 11pt/1.7 "Microsoft YaHei", "PingFang SC", sans-serif; }
    main { box-sizing: border-box; max-width: 210mm; margin: 0 auto; padding: 16mm; }
    header { border-bottom: 2px solid currentColor; padding-bottom: 5mm; }
    h1 { margin: 2mm 0; font-size: 22pt; }
    h2 { margin: 0 0 1mm; font-size: 12.5pt; }
    h3 { margin: 0 0 1mm; font-size: 10.5pt; color: #4a5568; }
    p { margin: 0 0 1.5mm; }
    section { margin-top: 7mm; break-inside: avoid; }
    .finding { border-left: 2px solid #b08d57; padding: 2mm 0 2mm 4mm; }
    .finding + .finding { margin-top: 5mm; }
    .meta { font-size: 9.5pt; color: #4a5568; }
    .law { font-size: 9.5pt; color: #33415c; }
    dl div { display: grid; grid-template-columns: 1fr auto; gap: 6mm; padding: 1.5mm 0; border-bottom: 1px solid #d5dbe3; }
    dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
    footer { margin-top: 8mm; border-top: 1px solid currentColor; padding-top: 4mm; font-size: 9.5pt; }
    button { margin-top: 8mm; padding: 2mm 4mm; font: inherit; }
    @media print { button { display: none; } }
  `)
  doc.head.append(style)

  const main = doc.createElement('main')
  const header = doc.createElement('header')
  const stamp = make('time', new Date().toLocaleString('zh-CN', { hour12: false }))
  stamp.dateTime = new Date().toISOString()
  const dateLine = make('p', '生成时间：')
  dateLine.append(stamp)
  header.append(
    make('p', 'ClauseGuard · 完整审查报告'),
    make('h1', '合同审查报告'),
    dateLine,
    make('p', '本报告在浏览器本地生成，未上传；报告含合同条款摘录，请注意保管。'),
  )

  const section = (heading: string, rows: readonly (readonly [string, string | number])[]) => {
    const block = doc.createElement('section')
    block.append(make('h2', heading))
    const list = doc.createElement('dl')
    for (const [label, value] of rows) {
      const row = doc.createElement('div')
      row.append(make('dt', label), make('dd', String(value)))
      list.append(row)
    }
    block.append(list)
    return block
  }

  const detail = doc.createElement('section')
  detail.append(make('h2', '逐条核对'))
  if (!result.findings.length) detail.append(make('p', '本次未检出明显风险。仍建议逐条核对合同原文。'))
  for (const finding of [...result.findings].sort((a, b) => {
    const order = { high: 0, medium: 1, low: 2 }
    return (order[a.risk_level] ?? 3) - (order[b.risk_level] ?? 3)
  })) {
    const item = doc.createElement('article')
    item.className = 'finding'
    item.append(
      make('h3', `${finding.risk_level_name} · ${finding.scenario}`),
      make('h2', finding.clause_title || `第 ${finding.clause_index} 条`),
    )
    if (finding.clause_excerpt) item.append(make('p', `原文：${finding.clause_excerpt.replace(/\s+/g, ' ').slice(0, 180)}`))
    item.append(make('p', `为什么要看：${finding.advice}`))
    for (const citation of finding.citations) {
      item.append(make('p', `依据：${citation.law_name} ${citation.article}`))
    }
    if (finding.script) item.append(make('p', `可以这样说：${finding.script}`))
    detail.append(item)
  }

  const footer = doc.createElement('footer')
  footer.append(make('h2', '使用说明'), make('p', summaryDisclaimer), make('p', '重大合同请咨询执业律师，或拨打公共法律服务热线 12348。'))
  const printButton = make('button', '打印 / 另存为 PDF')
  printButton.type = 'button'

  main.append(header, section('审查概况', overview), section('风险分布与复核', risks), detail, footer, printButton)
  doc.body.replaceChildren(main)
  return printButton
}

export function ReportExportButton({ result }: ReportExportButtonProps) {
  const [error, setError] = useState('')

  const download = () => {
    if (!result) return
    setError('')
    let url: string | undefined
    let link: HTMLAnchorElement | undefined

    try {
      url = URL.createObjectURL(new Blob([buildSummary(result)], { type: 'text/plain;charset=utf-8' }))
      link = document.createElement('a')
      link.href = url
      link.download = 'clauseguard-summary.txt'
      document.body.appendChild(link)
      link.click()
    } catch {
      setError('无法发起下载，请重试。')
    } finally {
      link?.remove()
      const downloadUrl = url
      if (downloadUrl) window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000)
    }
  }

  const print = () => {
    if (!result) return
    setError('')
    let report: Window | null = null

    try {
      const printWindow = window.open('', '_blank')
      if (!printWindow) {
        setError('打印窗口被拦截，请允许弹出窗口后重试。')
        return
      }

      report = printWindow
      printWindow.opener = null
      const printButton = preparePrintReport(printWindow.document, summarize(result))
      printButton.onclick = () => printWindow.print()
      printWindow.focus()
      printWindow.print()
    } catch {
      report?.close()
      setError('无法打开打印摘要，请重试。')
    }
  }

  const printFull = () => {
    if (!result) return
    setError('')
    let report: Window | null = null

    try {
      const printWindow = window.open('', '_blank')
      if (!printWindow) {
        setError('打印窗口被拦截，请允许弹出窗口后重试。')
        return
      }

      report = printWindow
      printWindow.opener = null
      const printButton = prepareFullReport(printWindow.document, result)
      printButton.onclick = () => printWindow.print()
      printWindow.focus()
      printWindow.print()
    } catch {
      report?.close()
      setError('无法打开完整报告，请重试。')
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn-ghost min-h-9" disabled={!result} onClick={download}>
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        下载脱敏摘要
      </button>
      <button type="button" className="btn-ghost min-h-9" disabled={!result} onClick={print}>
        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
        打印摘要 / 另存为 PDF
      </button>
      <button type="button" className="btn-ghost min-h-9" disabled={!result} onClick={printFull} title="包含条款摘录与建议，仅在本地生成">
        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
        打印完整报告
      </button>
      {error && result && <span role="alert" className="text-xs text-risk-high">{error}</span>}
    </div>
  )
}
