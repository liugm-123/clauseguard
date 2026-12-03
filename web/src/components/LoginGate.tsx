import { useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff, KeyRound, ShieldCheck, Sparkles } from 'lucide-react'
import { DEMO_ACCOUNT, DEMO_PASSWORD, useAuthStore } from '@/store/authStore'

export function LoginGate() {
  const login = useAuthStore((state) => state.login)
  const error = useAuthStore((state) => state.error)
  const [password, setPassword] = useState('')
  const [reveal, setReveal] = useState(false)
  const [shake, setShake] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (login(DEMO_ACCOUNT, password)) return
    setShake(true)
    window.setTimeout(() => setShake(false), 420)
    inputRef.current?.focus()
    inputRef.current?.select()
  }

  return (
    <div className="login-shell relative min-h-dvh overflow-hidden px-5 py-10 sm:px-8">
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="login-glow login-glow-a" />
        <div className="login-glow login-glow-b" />
        <div className="login-grid" />
      </div>

      <div className="relative mx-auto grid min-h-[calc(100dvh-5rem)] max-w-6xl items-center gap-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)]">
        <section aria-labelledby="login-title">
          <div className="flex items-center gap-3">
            <div className="brand-icon flex h-11 w-11 items-center justify-center rounded-xl">
              <ShieldCheck className="h-6 w-6 text-[#e6cfa1]" aria-hidden="true" />
            </div>
            <div>
              <p className="editorial-title text-lg font-semibold text-white">契约哨兵</p>
              <p className="text-[11px] font-medium tracking-[.22em] text-slate-400">CLAUSEGUARD</p>
            </div>
          </div>

          <p className="mt-10 inline-flex items-center gap-2 text-[11px] font-semibold tracking-[.2em] text-[#d7bd89]">
            <span className="h-px w-8 bg-[#b69b67]" aria-hidden="true" /> 签约前的最后一道校对
          </p>
          <h1 id="login-title" className="editorial-title mt-5 text-[clamp(2.4rem,5vw,4rem)] font-semibold leading-[1.16] text-white">
            把合同读成
            <br />
            <span className="text-[#e6cfa1]">一份可修改的清单。</span>
          </h1>
          <p className="mt-6 max-w-md text-[15px] leading-8 text-slate-300">
            逐条定位风险、对照法律依据、在纸面上直接批注与改写，最后导出一份可以直接发给对方的正式合同。
          </p>

          <ul className="mt-8 grid gap-3 text-sm text-slate-300 sm:grid-cols-2">
            {[
              ['逐条风险定位', '高风险条款在纸面上直接标红'],
              ['红笔批注', '像改论文一样，在合同上圈出问题'],
              ['条款改写', '内置修改建议，也可自行编辑'],
              ['正式导出', '批注版与修订版都能打印成 PDF'],
            ].map(([title, detail]) => (
              <li key={title} className="login-feature">
                <span className="login-feature-dot" aria-hidden="true" />
                <div>
                  <p className="text-[13px] font-semibold text-slate-100">{title}</p>
                  <p className="mt-0.5 text-xs leading-5 text-slate-400">{detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="login-card-title" className="login-card">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="flex items-center gap-2 text-[11px] font-semibold tracking-[.18em] text-[#d7bd89]">
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> 评审专线
              </p>
              <h2 id="login-card-title" className="mt-2 text-xl font-semibold text-white">输入访问密码</h2>
              <p className="mt-1 text-xs leading-5 text-slate-400">演示账号已填写，只需输入下方给出的密码即可进入。</p>
            </div>
            <span className="login-badge">DEMO</span>
          </div>

          <div className="login-credential mt-6">
            <p className="text-[11px] font-semibold tracking-[.14em] text-[#c9b48c]">演示凭证</p>
            <dl className="mt-2 space-y-1.5 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-xs text-slate-400">账号</dt>
                <dd className="font-mono text-[13px] text-slate-100">{DEMO_ACCOUNT}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-xs text-slate-400">密码</dt>
                <dd className="font-mono text-[13px] tracking-wide text-[#f0dcb4]">{DEMO_PASSWORD}</dd>
              </div>
            </dl>
          </div>

          <form className={shake ? 'mt-6 animate-shake' : 'mt-6'} onSubmit={submit} noValidate>
            <label htmlFor="login-account" className="block text-xs font-medium text-slate-300">账号</label>
            <input
              id="login-account"
              className="login-input mt-1.5 text-slate-400"
              value={DEMO_ACCOUNT}
              readOnly
              tabIndex={-1}
              aria-readonly="true"
            />

            <label htmlFor="login-password" className="mt-4 block text-xs font-medium text-slate-300">密码</label>
            <div className="relative mt-1.5">
              <input
                ref={inputRef}
                id="login-password"
                type={reveal ? 'text' : 'password'}
                className="login-input pr-11"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                autoFocus
                placeholder="请输入上方的演示密码"
                aria-describedby={error ? 'login-error' : 'login-help'}
                aria-invalid={Boolean(error)}
              />
              <button
                type="button"
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-400 hover:text-white"
                onClick={() => setReveal((value) => !value)}
                aria-label={reveal ? '隐藏密码' : '显示密码'}
                aria-pressed={reveal}
              >
                {reveal ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>

            <p id="login-help" className="mt-2 text-[11px] leading-5 text-slate-500">
              这是本地演示环境：合同与批注只保留在你的浏览器里。
            </p>
            {error && (
              <p id="login-error" role="alert" className="mt-2 text-xs text-risk-high">{error}</p>
            )}

            <button type="submit" className="login-submit mt-5 w-full">
              进入审查工作台
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          <p className="mt-5 flex items-start gap-2 text-[11px] leading-5 text-slate-500">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#c9b48c]" aria-hidden="true" />
            进入后可先看「使用说明」，再用「审查租房完整示例」体验全部流程。
          </p>
        </section>
      </div>
    </div>
  )
}
