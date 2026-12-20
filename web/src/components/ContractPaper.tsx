import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { Eraser, Maximize2, Minus, PenLine, Plus, Printer, RotateCcw, Trash2 } from 'lucide-react'
import type { ReviewResult } from '@/lib/types'
import { buildBlocks, contractTitle, paginate, shortHash, splitOversized, type DocBlock, type PaperPage } from '@/lib/contractDoc'
import { printHtml } from '@/lib/print'
import { useToast } from '@/store/toastStore'
import { InkCanvas, type InkStroke } from './InkCanvas'

const PAGE_WIDTH = 794
const PAGE_HEIGHT = 1123
const PAD_X = 66
const PAD_TOP = 62
const PAD_BOTTOM = 58
const CONTENT_HEIGHT = PAGE_HEIGHT - PAD_TOP - PAD_BOTTOM
const BLOCK_GAP = 14

const RISK_LABEL: Record<string, string> = { high: '高风险', medium: '中风险', low: '提示' }

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char] ?? char))
}

function bodyOf(block: DocBlock): string {
  if (block.title && block.text.startsWith(block.title)) return block.text.slice(block.title.length).replace(/^\s+/, '')
  return block.text
}

function withEvidence(text: string, quote?: string) {
  if (!quote || quote.length < 6) return text
  const position = text.indexOf(quote)
  if (position < 0) return text
  return (
    <>
      {text.slice(0, position)}
      <mark className="paper-evidence">{quote}</mark>
      {text.slice(position + quote.length)}
    </>
  )
}

function InkStoreKey(text: string) {
  return `clauseguard.ink.v1.${shortHash(text)}`
}

function loadInk(key: string): Record<string, InkStroke[]> {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, InkStroke[]>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function ContractPaper({ text, result, onRevise }: { text: string; result: ReviewResult | null; onRevise?: (index: number, quote: string) => void }) {
  const blocks = useMemo(() => splitOversized(buildBlocks(text, result)), [text, result])
  const [pages, setPages] = useState<PaperPage[]>([])
  const [zoom, setZoom] = useState(1)
  const [fitWidth, setFitWidth] = useState(true)
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen')
  const [inking, setInking] = useState(false)
  const [strokes, setStrokes] = useState<Record<string, InkStroke[]>>({})
  const [lastEditedPage, setLastEditedPage] = useState<string | null>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const showToast = useToast((state) => state.show)
  const storeKey = useMemo(() => (text ? InkStoreKey(text) : ''), [text])
  const title = useMemo(() => contractTitle(text), [text])
  const date = useMemo(() => new Date().toLocaleDateString('zh-CN'), [])
  const bodyText = (block: DocBlock) => {
    const body = bodyOf(block)
    return block.isPreamble && body.startsWith(title) ? body.slice(title.length).trimStart() : body
  }

  useEffect(() => {
    if (!storeKey) {
      setStrokes({})
      return
    }
    setStrokes(loadInk(storeKey))
  }, [storeKey])

  const persist = useCallback((next: Record<string, InkStroke[]>) => {
    setStrokes(next)
    if (!storeKey) return
    try {
      localStorage.setItem(storeKey, JSON.stringify(next))
    } catch {
      /* 配额不足时忽略 */
    }
  }, [storeKey])

  const updatePageInk = useCallback((pageKey: string, next: InkStroke[]) => {
    setLastEditedPage(pageKey)
    persist({ ...strokes, [pageKey]: next })
  }, [persist, strokes])

  useLayoutEffect(() => {
    const container = measureRef.current
    if (!container || !blocks.length) {
      setPages(blocks.length ? [{ blocks, page: 1 }] : [])
      return
    }
    const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-measure-block]'))
    const heights = nodes.map((node) => node.getBoundingClientRect().height)
    setPages(paginate(blocks, heights, CONTENT_HEIGHT, BLOCK_GAP))
  }, [blocks])

  useEffect(() => {
    if (!fitWidth) return
    const element = scrollRef.current
    if (!element) return
    const compute = () => {
      const available = element.clientWidth - 48
      setZoom(Math.min(1.05, Math.max(0.5, available / PAGE_WIDTH)))
    }
    compute()
    const observer = new ResizeObserver(compute)
    observer.observe(element)
    return () => observer.disconnect()
  }, [fitWidth])

  const changeZoom = (next: number) => {
    setFitWidth(false)
    setZoom(Math.min(1.6, Math.max(0.4, Number(next.toFixed(2)))))
  }

  const clearPage = (page: PaperPage) => {
    const next = { ...strokes }
    delete next[String(page.page)]
    persist(next)
    setLastEditedPage(null)
  }

  const exportAnnotated = () => {
    const canvases = Array.from(document.querySelectorAll<HTMLCanvasElement>('canvas[data-page]'))
    const inkImages = new Map<string, string>()
    for (const canvas of canvases) {
      const page = canvas.dataset.page
      if (page) inkImages.set(page, canvas.toDataURL('image/png'))
    }

    const pageHtml = pages.map((page) => {
      const blocksHtml = page.blocks.map((block) => {
        const risk = block.risk ? `<span class="badge badge-${block.risk}">${RISK_LABEL[block.risk]}</span>` : ''
        const raw = bodyOf(block)
        // 与屏幕一致：合同开头不重复标题，否则正文会整体下移、批注错位
        const bodyText = block.isPreamble && raw.startsWith(title) ? raw.slice(title.length).trimStart() : raw
        const body = escapeHtml(bodyText).replace(/\n/g, '<br />')
        const heading = block.title && !block.isPreamble ? `<h3>${escapeHtml(block.title)}</h3>` : ''
        return `<div class="block ${block.risk ? `risk-${block.risk}` : ''}">${heading}<p>${body}</p>${risk}</div>`
      }).join('')
      const ink = inkImages.get(String(page.page))
      return `<section class="page">
        <header><span>${escapeHtml(title)}</span><span>审阅样张 · ${date}</span></header>
        <div class="body">${blocksHtml}</div>
        <footer><span>ClauseGuard · 仅供核对，不构成法律意见</span><span>第 ${page.page} / ${pages.length} 页</span></footer>
        ${ink ? `<img class="ink" src="${ink}" alt="手写批注" />` : ''}
      </section>`
    }).join('')

    const doc = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><title>${escapeHtml(title)} · 批注版</title>
      <style>
        @page { size: A4; margin: 0; }
        * { box-sizing: border-box; }
        body { margin: 0; background: #fff; color: #1f2a37; font-family: "Source Han Serif SC", "Songti SC", SimSun, serif; }
        .page { position: relative; width: 794px; height: 1123px; padding: 62px 66px 58px; overflow: hidden; page-break-after: always; background: #fffdf8; }
        .page:last-child { page-break-after: auto; }
        header { position: absolute; top: 28px; left: 66px; right: 66px; display: flex; justify-content: space-between; font-size: 11px; letter-spacing: .08em; color: #8a7f6d; border-bottom: 1px solid #ddd2bf; padding-bottom: 8px; }
        .body { font-size: 15.5px; line-height: 2.05; }
        .block { position: relative; margin-bottom: 14px; padding-left: 10px; border-left: 3px solid transparent; }
        .block h3 { margin: 0 0 3px; font-size: 16.5px; letter-spacing: .02em; }
        .block p { margin: 0; white-space: normal; }
        .risk-high { border-left-color: #b8382f; background: rgba(184, 56, 47, .05); }
        .risk-medium { border-left-color: #b07a2a; background: rgba(176, 122, 42, .05); }
        .risk-low { border-left-color: #3f7d5c; background: rgba(63, 125, 92, .04); }
        .badge { position: absolute; top: 0; right: 0; font-size: 10px; padding: 1px 6px; border-radius: 999px; border: 1px solid currentColor; }
        .badge-high { color: #b8382f; } .badge-medium { color: #b07a2a; } .badge-low { color: #3f7d5c; }
        footer { position: absolute; left: 66px; right: 66px; bottom: 26px; display: flex; justify-content: space-between; font-size: 10.5px; color: #8a7f6d; border-top: 1px solid #ddd2bf; padding-top: 8px; }
        .ink { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
      </style></head><body>${pageHtml}
      </body></html>`

    if (!printHtml(doc)) {
      showToast('无法打开打印视图，请检查浏览器设置后重试', 'error')
    }
  }

  if (!text.trim()) {
    return (
      <div className="panel p-10 text-center text-sm text-slate-400">
        先载入或粘贴一份合同，再回到这里查看纸面效果。
      </div>
    )
  }

  const totalInk = Object.values(strokes).reduce((sum, item) => sum + item.length, 0)

  return (
    <section className="paper-view view-enter" aria-label="合同纸面审阅">
      <div className="paper-toolbar no-print">
        <div className="flex items-center gap-1">
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => changeZoom(zoom - 0.1)} aria-label="缩小">
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="w-14 text-center text-xs tabular-nums text-slate-300">{Math.round(zoom * 100)}%</span>
          <button type="button" className="btn-ghost min-h-9 px-2" onClick={() => changeZoom(zoom + 0.1)} aria-label="放大">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2.5 text-xs" onClick={() => setFitWidth(true)} aria-pressed={fitWidth}>
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            适应宽度
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-[11px] text-slate-500">批注</span>
          <button
            type="button"
            className={clsx('btn-ghost min-h-9 px-2.5 text-xs', inking && tool === 'pen' && 'border-risk-high/60 text-risk-high')}
            aria-pressed={inking && tool === 'pen'}
            onClick={() => { setTool('pen'); setInking(true) }}
            title="红笔批注"
          >
            <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
            红笔
          </button>
          <button
            type="button"
            className={clsx('btn-ghost min-h-9 px-2.5 text-xs', inking && tool === 'eraser' && 'border-accent/60 text-white')}
            aria-pressed={inking && tool === 'eraser'}
            onClick={() => { setTool('eraser'); setInking(true) }}
            title="橡皮"
          >
            <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
            橡皮
          </button>
          <button
            type="button"
            className="btn-ghost min-h-9 px-2.5 text-xs"
            onClick={() => {
              const target = lastEditedPage ?? [...pages].reverse().find((page) => (strokes[String(page.page)] ?? []).length)?.page
              if (target === undefined) return
              const list = strokes[String(target)] ?? []
              if (list.length) updatePageInk(String(target), list.slice(0, -1))
            }}
            disabled={!totalInk}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            撤销
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2.5 text-xs" onClick={() => setInking(false)} aria-pressed={!inking}>
            浏览
          </button>
        </div>

        <button type="button" className="btn-primary min-h-9 px-3 text-xs" onClick={exportAnnotated}>
          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
          导出批注合同
        </button>
      </div>

      <p className="paper-hint no-print">
        {inking ? '在纸面上按住拖动即可批注；批注只保存在本机。' : '提示：切到「红笔」后可直接在页面上圈画，导出时会一并打印。'}
        {totalInk > 0 && <span className="ml-2 text-slate-500">已有 {totalInk} 笔批注</span>}
      </p>

      <div
        ref={scrollRef}
        className="paper-scroll scroll-area"
        onTouchStart={(event) => {
          if (event.touches.length !== 2) {
            pinch.current = null
            return
          }
          const [a, b] = [event.touches[0], event.touches[1]]
          pinch.current = { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), zoom }
          setFitWidth(false)
        }}
        onTouchMove={(event) => {
          if (event.touches.length !== 2 || !pinch.current) return
          const [a, b] = [event.touches[0], event.touches[1]]
          const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
          if (!pinch.current.distance) return
          setZoom(Math.min(1.6, Math.max(0.4, pinch.current.zoom * (distance / pinch.current.distance))))
        }}
        onTouchEnd={() => { pinch.current = null }}
      >
        <div className="paper-scale" style={{ width: PAGE_WIDTH * zoom, height: pages.length * (PAGE_HEIGHT + 24) * zoom }}>
          <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top left', width: PAGE_WIDTH }}>
            {pages.map((page) => (
              <article key={page.page} className="paper-page" aria-label={`第 ${page.page} 页`}>
                <header className="paper-page-head">
                  <span>{title}</span>
                  <span>审阅样张 · {date}</span>
                </header>
                <div className="paper-page-body">
                  {page.blocks.map((block) => (
                    <div
                      key={block.key}
                      className={clsx('paper-block', block.risk && `paper-risk-${block.risk}`)}
                      data-block-index={block.index}
                    >
                      <span className="paper-block-index" aria-hidden="true">{String(block.index).padStart(2, '0')}</span>
                      {(block.title && !block.isPreamble) && <h3 className="paper-block-title">{block.title}</h3>}
                      <p className="paper-block-text">{withEvidence(bodyText(block), block.finding?.evidence_quote)}</p>
                      {block.risk && <span className={`paper-risk-badge paper-risk-badge-${block.risk}`}>{RISK_LABEL[block.risk]}</span>}
                      {onRevise && block.risk && (
                        <button
                          type="button"
                          className="paper-revise no-print"
                          onClick={(event) => {
                            const blockElement = event.currentTarget.closest('.paper-block')
                            const selection = window.getSelection()
                            const quote = selection && selection.rangeCount && blockElement && selection.anchorNode && blockElement.contains(selection.anchorNode)
                              ? selection.toString().trim().slice(0, 200)
                              : ''
                            onRevise(block.index, quote)
                          }}
                        >
                          去修订
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <footer className="paper-page-foot">
                  <span>ClauseGuard · 仅供核对，不构成法律意见</span>
                  <span>第 {page.page} / {pages.length} 页</span>
                </footer>
                <p className="sr-only">
                  第 {page.page} 页包含 {(strokes[String(page.page)] ?? []).length} 笔手写批注。批注为视觉标注，不参与文本检索；可使用「导出批注合同」打印查看。
                </p>
                <div className={clsx('paper-ink', !inking && 'paper-ink-idle')}>
                  <InkCanvas
                    pageKey={String(page.page)}
                    strokes={strokes[String(page.page)] ?? []}
                    tool={tool}
                    onChange={(next) => updatePageInk(String(page.page), next)}
                    ariaLabel={`第 ${page.page} 页手写批注`}
                  />
                </div>
                {inking && (strokes[String(page.page)] ?? []).length > 0 && (
                  <button type="button" className="paper-clear no-print" onClick={() => clearPage(page)}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> 清除本页批注
                  </button>
                )}
              </article>
            ))}
          </div>
        </div>
      </div>

      <div ref={measureRef} className="paper-measure paper-page-body" style={{ width: PAGE_WIDTH - PAD_X * 2 }} aria-hidden="true">
        {blocks.map((block) => (
          <div key={block.key} className={clsx('paper-block', block.risk && `paper-risk-${block.risk}`)} data-measure-block>
            {(block.title && !block.isPreamble) && <h3 className="paper-block-title">{block.title}</h3>}
            {/* 必须与屏幕上的渲染完全一致（含高亮引文的 mark），否则测量高度偏差会让分页溢出、批注错位 */}
            <p className="paper-block-text">{withEvidence(bodyText(block), block.finding?.evidence_quote)}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
