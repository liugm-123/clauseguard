import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, FileText, Mic, MicOff } from 'lucide-react'
import clsx from 'clsx'
import { useReviewStore } from '@/store/reviewStore'
import { useToast } from '@/store/toastStore'
import { ContractActions } from './Header'

type SpeechCtor = new () => {
  lang: string
  continuous: boolean
  interimResults: boolean
  start: () => void
  stop: () => void
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
}

function stopSpeech(rec: InstanceType<SpeechCtor>) {
  rec.onresult = rec.onerror = rec.onend = null
  try {
    rec.stop()
  } catch {
    return
  }
}

export function ContractInput() {
  const text = useReviewStore((s) => s.text)
  const setText = useReviewStore((s) => s.setText)
  const phase = useReviewStore((s) => s.phase)
  const result = useReviewStore((s) => s.result)
  const [collapsed, setCollapsed] = useState(false)
  const [listening, setListening] = useState(false)
  const recognition = useRef<InstanceType<SpeechCtor> | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const collapseRef = useRef<HTMLButtonElement>(null)
  const showToast = useToast((s) => s.show)
  const count = Array.from(text.trim()).length

  useEffect(() => {
    if (result) {
      if (document.activeElement === textareaRef.current) collapseRef.current?.focus()
      setCollapsed(true)
    } else {
      setCollapsed(false)
    }
  }, [phase, result, text])

  useEffect(() => {
    const unsubscribe = useReviewStore.subscribe((state) => {
      const rec = recognition.current
      if (state.phase !== 'reviewing' || !rec) return
      recognition.current = null
      setListening(false)
      stopSpeech(rec)
    })
    return () => {
      unsubscribe()
      const rec = recognition.current
      recognition.current = null
      if (rec) stopSpeech(rec)
    }
  }, [])

  const toggleSpeech = () => {
    const active = recognition.current
    if (active) {
      recognition.current = null
      setListening(false)
      stopSpeech(active)
      return
    }
    if (useReviewStore.getState().phase === 'reviewing') return
    const Ctor = (window as unknown as { webkitSpeechRecognition?: SpeechCtor; SpeechRecognition?: SpeechCtor })
      .SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: SpeechCtor }).webkitSpeechRecognition
    if (!Ctor) {
      showToast('当前浏览器不支持语音输入，请使用 Chrome / Edge', 'error')
      return
    }
    if (!window.confirm('语音识别由浏览器提供，音频可能发送给浏览器的语音服务。请避免朗读个人信息。继续吗？')) return
    const rec = new Ctor()
    rec.lang = 'zh-CN'
    rec.continuous = true
    rec.interimResults = false
    rec.onresult = (event) => {
      if (recognition.current !== rec) return
      let transcript = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i]?.[0]?.transcript ?? ''
      }
      if (transcript) {
        const state = useReviewStore.getState()
        state.setText(`${state.text}${transcript}`)
      }
    }
    const finish = () => {
      if (recognition.current !== rec) return
      recognition.current = null
      setListening(false)
    }
    rec.onerror = finish
    rec.onend = finish
    recognition.current = rec
    setListening(true)
    try {
      rec.start()
      showToast('语音输入已开启：说话内容会追加到合同末尾', 'info')
    } catch {
      finish()
      showToast('无法启动语音输入，请检查麦克风权限', 'error')
    }
  }

  return (
    <section id="contract-input" className="px-4 pt-4 md:px-6">
      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <FileText className="h-3.5 w-3.5" />
            <h2 className="text-sm font-semibold text-slate-100">合同原文</h2>
            <span className="text-slate-600">·</span>
            <span className="tabular-nums">{count.toLocaleString('zh-CN')} / 20,000 字符</span>
            {count > 0 && count < 20 && (
              <span className="text-risk-medium">至少 20 个字符</span>
            )}
            {count > 20000 && <span role="status" className="text-risk-high">已超限，请拆分合同</span>}
          </div>
          <div className="flex items-center gap-1">
            <button
              className={clsx('btn-ghost min-h-10 px-2.5 text-xs', listening && 'text-risk-high')}
              onClick={toggleSpeech}
              aria-label={listening ? '停止语音输入' : '开始语音输入'}
              title="语音输入（Web Speech API）"
              disabled={phase === 'reviewing'}
            >
              {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{listening ? '停止' : '语音'}</span>
            </button>
            <button
              ref={collapseRef}
              id="contract-input-toggle"
              className="btn-ghost min-h-10 px-2.5 text-xs"
              onClick={() => setCollapsed((v) => !v)}
              disabled={phase === 'reviewing'}
              title={collapsed ? '展开编辑' : '收起'}
              aria-expanded={!collapsed}
              aria-controls="contract-input-text"
            >
              {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{collapsed ? '展开' : '收起'}</span>
            </button>
          </div>
        </div>

        <div className={clsx('transition-all duration-300', collapsed ? 'max-h-0 opacity-0' : 'max-h-[280px] opacity-100')}>
          <textarea
            ref={textareaRef}
            id="contract-input-text"
            aria-label="待审查的合同原文"
            tabIndex={collapsed ? -1 : undefined}
            aria-hidden={collapsed || undefined}
            value={text}
            readOnly={phase === 'reviewing'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.stopPropagation()
                if (e.repeat || e.nativeEvent.isComposing) return
                e.preventDefault()
                void useReviewStore.getState().runReview()
              }
            }}
            spellCheck={false}
            placeholder="粘贴合同原文。建议保留条款标题、编号和换行，并先删除姓名、身份证号、地址等个人信息。"
            className="scroll-area h-[124px] w-full resize-none bg-transparent px-4 py-3 text-base leading-relaxed text-slate-100 placeholder:text-slate-400 sm:text-sm"
          />
        </div>

        {!collapsed && <div className="border-t border-white/10 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ContractActions />
            {text && phase !== 'reviewing' && <button type="button" className="btn-ghost min-h-10" onClick={() => {
              if (!window.confirm('清空合同正文和本次审查报告吗？')) return
              if (recognition.current) {
                stopSpeech(recognition.current)
                recognition.current = null
                setListening(false)
              }
              setText('')
              textareaRef.current?.focus()
            }}>清空正文</button>}
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-400">默认不调用外部模型 · 每次最多 80 个条款单元</p>
        </div>}

        {collapsed && (
          <div className="flex items-center justify-between gap-3 px-4 py-2 text-[12px] text-slate-500">
            <span className="truncate">{text.slice(0, 60) || '（暂无内容）'}…</span>
            <span className="shrink-0 text-slate-600">
              {phase === 'reviewing' ? '审查进行中' : result ? '已生成报告' : '待审查'}
            </span>
          </div>
        )}
      </div>
    </section>
  )
}
