import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, FileText, FileUp, Mic, MicOff } from 'lucide-react'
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

function decodeContractFile(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  let content: string
  try {
    content = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    throw new Error('文件编码无效或不受支持，请另存为 UTF-8 后重试')
  }
  if (Array.from(content).some((char) => {
    const code = char.charCodeAt(0)
    return (code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159)
  })) {
    throw new Error('文件包含非文本控制字符，请确认是 TXT 或 Markdown 文件，并以 UTF-8 另存后重试')
  }
  if (!content.trim()) throw new Error('文件没有可导入的正文')
  return content.replace(/\r\n?/g, '\n')
}

export function ContractInput() {
  const text = useReviewStore((s) => s.text)
  const setText = useReviewStore((s) => s.setText)
  const phase = useReviewStore((s) => s.phase)
  const result = useReviewStore((s) => s.result)
  const [collapsed, setCollapsed] = useState(false)
  const [listening, setListening] = useState(false)
  const [readingFile, setReadingFile] = useState(false)
  const recognition = useRef<InstanceType<SpeechCtor> | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const fileRead = useRef<symbol | null>(null)
  const focusAfterImport = useRef(false)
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
    if (readingFile || collapsed || !focusAfterImport.current) return
    focusAfterImport.current = false
    textareaRef.current?.focus()
  }, [readingFile, collapsed])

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
      fileRead.current = null
      const rec = recognition.current
      recognition.current = null
      if (rec) stopSpeech(rec)
    }
  }, [])

  const stopListening = () => {
    const rec = recognition.current
    if (!rec) return
    recognition.current = null
    setListening(false)
    stopSpeech(rec)
  }

  const importFile = async (file: File) => {
    if (fileRead.current || useReviewStore.getState().phase === 'reviewing') return
    if (!/\.(txt|md|markdown)$/i.test(file.name)) {
      showToast('请选择 .txt、.md 或 .markdown 文件', 'error')
      return
    }
    if (file.size > 1024 * 1024) {
      showToast('文件超过 1 MiB，请拆分后再导入', 'error')
      return
    }

    const request = Symbol()
    fileRead.current = request
    setReadingFile(true)
    try {
      const buffer = await file.arrayBuffer().catch(() => {
        throw new Error('无法读取本地文件，请重新选择文件后重试')
      })
      if (fileRead.current !== request) return
      const content = decodeContractFile(buffer)
      const current = useReviewStore.getState()
      if (current.phase === 'reviewing') {
        showToast('审查正在进行，未替换正文。请在审查结束后重新导入', 'info')
        return
      }
      if (current.text !== content) {
        const message = current.result
          ? '导入会覆盖当前正文并清除已有审查报告。继续吗？'
          : '导入会覆盖当前正文。继续吗？'
        if (current.text && !window.confirm(message)) return
        stopListening()
        current.setText(content)
        showToast('文件已导入，请核对正文后开始审查', 'success')
      } else {
        showToast('文件内容与当前正文相同，无需替换', 'info')
      }
      focusAfterImport.current = true
      setCollapsed(false)
    } catch (err) {
      if (fileRead.current === request) {
        showToast(err instanceof Error ? err.message : '导入失败，请重试', 'error')
      }
    } finally {
      if (fileRead.current === request) {
        fileRead.current = null
        setReadingFile(false)
      }
    }
  }

  const toggleSpeech = () => {
    if (recognition.current) {
      stopListening()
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
    <section id="contract-input" aria-labelledby="contract-input-title" className="px-4 pt-4 md:px-6">
      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#344157] px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="brand-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
              <FileText className="h-5 w-5 text-[#e2cba0]" aria-hidden="true" />
            </div>
            <div>
              <h2 id="contract-input-title" className="text-base font-semibold text-slate-100">合同原文</h2>
              <p className="mt-0.5 text-xs text-slate-400">编辑正文，核对后开始审查</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="正文编辑工具">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.markdown,text/plain,text/markdown"
              className="hidden"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file) void importFile(file)
              }}
            />
            <button
              type="button"
              className="btn-ghost min-h-10 px-2.5 text-xs"
              onClick={() => fileInputRef.current?.click()}
              aria-busy={readingFile}
              disabled={readingFile || phase === 'reviewing'}
              title="在浏览器中读取 TXT 或 Markdown，不上传文件"
            >
              <FileUp className="h-4 w-4" aria-hidden="true" />
              {readingFile ? '读取中…' : '导入本地文件'}
            </button>
            <button
              type="button"
              className={clsx('btn-ghost min-h-10 px-2.5 text-xs', listening && 'text-risk-high')}
              onClick={toggleSpeech}
              aria-label={listening ? '停止语音输入' : '开始语音输入'}
              title="语音输入（Web Speech API）"
              disabled={phase === 'reviewing' || (readingFile && !listening)}
            >
              {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{listening ? '停止' : '语音'}</span>
            </button>
            <button
              type="button"
              ref={collapseRef}
              id="contract-input-toggle"
              className="btn-ghost min-h-10 px-2.5 text-xs"
              onClick={() => setCollapsed((v) => !v)}
              disabled={phase === 'reviewing'}
              title={collapsed ? '展开编辑' : '收起'}
              aria-expanded={!collapsed}
              aria-controls="contract-input-editor"
            >
              {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{collapsed ? '展开' : '收起'}</span>
            </button>
          </div>
        </div>

        <div id="contract-input-editor" hidden={collapsed} className="px-4 py-4 sm:px-6">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <label htmlFor="contract-input-text" className="text-sm font-medium text-slate-200">待审正文</label>
            <div id="contract-input-count" className="flex flex-wrap items-center gap-x-2 text-xs text-slate-400">
              <span className="tabular-nums">{count.toLocaleString('zh-CN')} / 20,000 字符</span>
              {count > 0 && count < 20 && <span className="text-risk-medium">至少 20 个字符</span>}
              {count > 20000 && <span role="status" className="text-risk-high">已超限，请拆分合同</span>}
            </div>
          </div>
          <textarea
            ref={textareaRef}
            id="contract-input-text"
            aria-describedby="contract-input-count contract-input-help"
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
            placeholder="粘贴或输入合同正文，也可以导入 TXT 或 Markdown 文件。建议保留条款标题、编号和换行。"
            className="scroll-area block h-[clamp(11rem,28vh,19rem)] min-h-[9rem] w-full resize-y rounded-lg border border-[#344157] bg-[#111a29] px-4 py-3 text-base leading-relaxed text-slate-100 placeholder:text-slate-400 sm:px-5"
          />
          <p id="contract-input-help" className="mt-2 text-xs leading-5 text-slate-400">
            导入仅在本机读取（TXT / Markdown，UTF-8 或带 BOM 的 UTF-16，最大 1 MiB）。审查前请移除姓名、证件号码等个人信息。
          </p>
        </div>

        {!collapsed && <div className="border-t border-[#344157] px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ContractActions />
            {text && phase !== 'reviewing' && <button type="button" className="btn-ghost min-h-10" onClick={() => {
              if (!window.confirm('清空合同正文和本次审查报告吗？')) return
              stopListening()
              setText('')
              textareaRef.current?.focus()
            }}>清空正文</button>}
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-400">默认不调用外部模型 · 每次最多 80 个条款单元</p>
        </div>}

        {collapsed && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 text-xs text-slate-400 sm:px-6">
            <span className="min-w-0 flex-1 truncate">{text.trim() || '（暂无内容）'}</span>
            <span className="shrink-0 tabular-nums">
              {count.toLocaleString('zh-CN')} 字符 · {phase === 'reviewing' ? '审查进行中' : result ? '已生成报告' : '待审查'}
            </span>
          </div>
        )}
      </div>
    </section>
  )
}
