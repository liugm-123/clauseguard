import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { ArrowLeft, Camera, Loader2, Play, ShieldCheck, Sparkles } from 'lucide-react'
import clsx from 'clsx'
import { visionExtract } from '@/lib/api'
import { useReviewStore } from '@/store/reviewStore'
import { useToast } from '@/store/toastStore'

interface Health {
  ok: boolean
  engine: 'llm' | 'rule'
  vision: boolean
  model: string | null
}

export function Header({ onHome, onLogout, onEdit, onReport }: { onHome: (event: MouseEvent<HTMLAnchorElement>) => void; onLogout?: () => void; onEdit?: () => void; onReport?: () => void }) {
  const result = useReviewStore((state) => state.result)
  return (
    <header className="workspace-header flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 md:px-6">
      <a href="#review-main" onClick={() => document.getElementById('review-main')?.focus()} className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[#19263a] focus:px-4 focus:py-2">跳至审查内容</a>
      <div className="flex min-w-0 items-center gap-3 py-3 sm:py-4">
        <div className="brand-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
          <ShieldCheck className="h-6 w-6 text-[#e2cba0]" strokeWidth={1.8} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h1 className="editorial-title text-lg font-semibold leading-tight text-white sm:text-xl">契约哨兵 <span className="ml-1 font-sans text-xs font-medium tracking-wide text-slate-300">ClauseGuard</span></h1>
          <p className="mt-1 text-xs leading-5 text-slate-400">合同审查工作台</p>
        </div>
      </div>
      <nav aria-label="工作台导航" className="workspace-nav flex flex-wrap items-center gap-x-4 sm:gap-x-6">
      <a href="?" className="gap-1.5" onClick={onHome}><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />返回首页</a>
      <a href="#contract-input" onClick={(event) => {
        onEdit?.()
        const field = document.getElementById('contract-input-text')
        if (field?.offsetParent) {
          event.preventDefault()
          field.focus({ preventScroll: true })
        } else if (onEdit) {
          event.preventDefault()
        } else {
          document.getElementById('contract-input-toggle')?.focus({ preventScroll: true })
        }
      }}>合同编辑</a>
      {result && <a href="#report-title" onClick={(event) => {
        if (onReport) {
          event.preventDefault()
          onReport()
          return
        }
        document.getElementById('report-title')?.focus({ preventScroll: true })
      }}>审查报告</a>}
      <a href="#review-guide" onClick={() => {
        const guide = document.querySelector<HTMLDetailsElement>('#review-guide')
        if (guide) {
          guide.open = true
          guide.querySelector('summary')?.focus({ preventScroll: true })
        }
      }}>使用说明</a>
      {onLogout && <button type="button" className="workspace-nav-button" onClick={onLogout}>退出登录</button>}
      </nav>
    </header>
  )
}

export function ContractActions() {
  const samples = useReviewStore((s) => s.samples)
  const loadSample = useReviewStore((s) => s.loadSample)
  const runReview = useReviewStore((s) => s.runReview)
  const phase = useReviewStore((s) => s.phase)
  const text = useReviewStore((s) => s.text)
  const showToast = useToast((s) => s.show)
  const fileRef = useRef<HTMLInputElement>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [uploading, setUploading] = useState(false)
  const count = Array.from(text.trim()).length
  const canReview = !uploading && count >= 20 && count <= 20000

  useEffect(() => {
    fetch('/api/health')
      .then((r) => {
        if (!r.ok) throw new Error('服务暂不可用')
        return r.json()
      })
      .then((data: Health) => setHealth(data))
      .catch(() => setHealth(null))
  }, [])

  const onPickPhoto = async (file: File) => {
    if (file.size > 10 * 1024 * 1024 || !file.type.startsWith('image/')) {
      showToast('请选择不超过 10 MB 的图片', 'error')
      return
    }
    const originalText = useReviewStore.getState().text
    setUploading(true)
    try {
      const dataUri = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(new Error('读取图片失败'))
        reader.readAsDataURL(file)
      })
      const extracted = await visionExtract(dataUri)
      const current = useReviewStore.getState()
      if ((current.text !== originalText || current.phase === 'reviewing') && !window.confirm('等待识别期间合同已修改或重新审查。用照片识别结果替换当前正文吗？')) return
      current.setText(extracted)
      showToast(`识别完成（${extracted.length} 字），请核对后开始审查`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : '识别失败，请改用粘贴文本', 'error')
    } finally {
      setUploading(false)
    }
  }

  return (
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="合同审查操作">
        <span
          className={clsx(
            'hidden items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] sm:inline-flex',
            health?.engine === 'llm'
              ? 'border-risk-low/40 bg-risk-low/10 text-risk-low'
              : 'border-risk-medium/40 bg-risk-medium/10 text-risk-medium',
          )}
          title={health?.model ? `模型：${health.model}` : '未配置 Key 时为规则引擎'}
        >
          <Sparkles className="h-3 w-3" />
          {health?.engine === 'llm' ? '可选 AI 复核' : health ? '规则审查可用' : '服务状态待确认'}
        </span>

        <select
          className="min-h-10 max-w-full rounded-lg border border-white/10 bg-[#172235] px-2.5 text-sm text-slate-200 transition hover:border-white/25"
          defaultValue=""
          disabled={samples.length === 0 || uploading || phase === 'reviewing'}
          onChange={(e) => {
            if (e.target.value && (!text.trim() || window.confirm('载入示例会替换当前合同正文。继续吗？'))) void loadSample(e.target.value)
            e.currentTarget.value = ''
          }}
          aria-label="载入示例合同"
        >
          <option value="">{samples.length ? '载入完整示例…' : '完整示例暂不可用'}</option>
          {samples.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void onPickPhoto(file)
            e.currentTarget.value = ''
          }}
        />
        <button className="btn-ghost min-h-10" aria-label="拍照上传合同" onClick={() => {
          if (!health?.vision) {
            showToast('照片识别目前不可用，请粘贴合同文字', 'info')
            return
          }
          if (window.confirm('合同照片将发送至站点配置的外部视觉模型识别。请提前遮挡身份证号、住址和签名；识别成功将替换当前正文。继续选择照片吗？')) fileRef.current?.click()
        }} disabled={uploading || phase === 'reviewing'}>
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          <span>{uploading ? '识别中…' : '照片识别'}</span>
        </button>

        {phase === 'reviewing' ? <button type="button" className="btn-ghost min-h-10" onClick={() => useReviewStore.getState().reset()}>取消审查</button> : <button
          className="btn-primary min-h-10"
          onClick={() => void runReview()}
          disabled={!canReview}
          title="Ctrl / ⌘ + Enter"
        >
          <Play className="h-4 w-4" /> 开始规则审查
        </button>}
        {health?.engine === 'llm' && <button className="btn-ghost min-h-10" disabled={phase === 'reviewing' || !canReview} onClick={() => {
          if (window.confirm('AI 审查可能将合同正文或相关条款发送至站点配置的外部文本模型。建议先遮挡姓名、电话、证件号码和住址。允许本次调用吗？')) void runReview({ allowAI: true })
        }}><Sparkles className="h-4 w-4" /> AI 审查</button>}
      </div>
  )
}
