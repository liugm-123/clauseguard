import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { Copy, FileSignature, Loader2, X } from 'lucide-react'
import { streamLetterTokens } from '@/lib/api'
import { useReviewStore } from '@/store/reviewStore'
import { useToast } from '@/store/toastStore'

export function LetterModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const result = useReviewStore((s) => s.result)
  const [letter, setLetter] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [mode, setMode] = useState<'llm' | 'template' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const copyRef = useRef<HTMLButtonElement>(null)
  const requestRef = useRef<AbortController | null>(null)
  const onCloseRef = useRef(onClose)
  const showToast = useToast((s) => s.show)

  useLayoutEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!open || !dialog) return
    const trigger = document.activeElement
    const focusClose = () => closeRef.current?.focus({ preventScroll: true })
    focusClose()

    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target)) focusClose()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key === 'Enter')) {
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Escape' && !event.repeat) onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const controls = dialog.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
      if (!controls.length) return
      const first = controls[0]
      const last = controls[controls.length - 1]
      const active = document.activeElement
      if (!Array.from(controls).some((control) => control === active) || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault()
        const next = event.shiftKey ? last : first
        next.focus()
      }
    }

    document.addEventListener('focusin', onFocus)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('keydown', onKey, true)
      if (trigger instanceof HTMLElement && trigger !== document.body && trigger.isConnected) {
        trigger.focus({ preventScroll: true })
      }
      if (!document.activeElement || document.activeElement === document.body || dialog.contains(document.activeElement)) {
        document.getElementById('contract-input-toggle')?.focus({ preventScroll: true })
      }
    }
  }, [open])

  const generate = useCallback((allowAI: boolean) => {
    if (!open || useReviewStore.getState().result !== result) return
    requestRef.current?.abort()
    if (allowAI || document.activeElement === copyRef.current) closeRef.current?.focus({ preventScroll: true })
    setLetter('')
    setError(null)
    setMode(null)
    setStreaming(Boolean(result))
    if (!result) return
    const controller = new AbortController()
    requestRef.current = controller
    const isCurrent = () => !controller.signal.aborted && useReviewStore.getState().result === result

    const payload = {
      category_name: result.category_name,
      engine_mode: result.engine_mode,
      allow_ai: allowAI,
      findings: result.findings.map((f) => ({
        clause_title: f.clause_title,
        advice: f.advice,
        risk_level_name: f.risk_level_name,
        citations: f.citations.map((c) => ({ law_name: c.law_name, article: c.article })),
      })),
    }

    streamLetterTokens(
      payload,
      {
        onToken: (text) => {
          if (isCurrent()) setLetter((prev) => prev + text)
        },
        onDone: (m) => {
          if (!isCurrent()) return
          setMode(m)
          setStreaming(false)
        },
        onError: (message) => {
          if (!isCurrent()) return
          setError(message)
          setStreaming(false)
        },
      },
      controller.signal,
    ).catch((err: unknown) => {
      if (!isCurrent()) return
      setError(err instanceof Error ? err.message : '协商函生成失败，请关闭后重试')
      setStreaming(false)
    })
  }, [open, result])

  useLayoutEffect(() => {
    generate(false)
    return () => {
      requestRef.current?.abort()
      requestRef.current = null
    }
  }, [generate])

  if (!open) return null

  const copy = () => {
    if (!mode || !letter || useReviewStore.getState().result !== result) return
    if (!navigator.clipboard) {
      showToast('当前页面不支持一键复制，请手动选择文本', 'info')
      return
    }
    navigator.clipboard
      .writeText(letter)
      .then(() => showToast('协商函已复制，可直接发邮件或微信', 'success'))
      .catch(() => showToast('复制失败，请手动选择文本', 'error'))
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="panel flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden animate-fade-up"
      >
        <div className="panel-head">
          <span className="flex items-center gap-2">
            <FileSignature className="h-4 w-4 text-accent" />
            <span id={titleId}>协商函（流式生成）</span>
            {mode && (
              <span className="rounded bg-white/[0.06] px-1.5 py-[1px] text-[10px] text-slate-400">
                {mode === 'llm' ? 'DeepSeek 生成' : '规则模板'}
              </span>
            )}
          </span>
          <button ref={closeRef} type="button" aria-label="关闭协商函" className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white" onClick={onClose}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="scroll-area flex-1 whitespace-pre-wrap px-5 py-4 text-[13px] leading-[1.95] text-slate-200">
          {letter || (streaming ? '正在整理审查要点…' : result ? '暂无内容' : '暂无可用的审查报告')}
          {streaming && <span className="stream-caret" />}
          {error && <div role="alert" className="text-risk-high">{error}</div>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] px-4 py-3">
          <span className="text-[11px] text-slate-500">
            {streaming ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin" />
                逐字生成中，可先阅读已生成部分
              </span>
            ) : (
              error ? '生成未完成' : mode ? `${letter.length} 字 · 请核对后发送` : ''
            )}
          </span>
          <div className="flex gap-2">
            {result?.engine_mode === 'llm' && (
              <button
                type="button"
                className="btn-ghost h-8"
                title="将审查要点发送给 AI 生成协商函"
                onClick={() => {
                  if (window.confirm('协商函的条款标题、风险说明和相关法条将发送至站点配置的外部模型。允许本次调用吗？')) generate(true)
                }}
                disabled={streaming}
              >
                使用 AI 生成
              </button>
            )}
            <button type="button" className="btn-ghost h-8" onClick={onClose}>
              关闭
            </button>
            <button ref={copyRef} type="button" className="btn-primary h-8" onClick={copy} disabled={!mode || !letter}>
              <Copy className="h-3.5 w-3.5" />
              复制全文
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
