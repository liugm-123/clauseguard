import { Component, type ErrorInfo, type ReactNode } from 'react'
import { reportError } from '@/lib/telemetry'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[clauseguard] 页面渲染异常', error, info.componentStack)
    reportError(error, 'error-boundary')
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex min-h-dvh items-center justify-center px-6 py-16">
        <div className="max-w-lg">
          <p className="text-xs font-semibold tracking-[.14em] text-[#d7bd89]">CLAUSEGUARD</p>
          <h1 className="editorial-title mt-3 text-2xl font-semibold text-white sm:text-3xl">页面遇到了一点问题</h1>
          <p className="mt-4 text-sm leading-7 text-slate-300">
            当前操作没能完成。合同正文只保存在本机浏览器里，刷新不会把内容发送到任何地方；刷新后可以继续从上次的审查结果查看。
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" className="btn min-h-11" onClick={() => window.location.reload()}>刷新页面</button>
            <button type="button" className="btn-ghost min-h-11" onClick={() => this.setState({ error: null })}>重试当前页面</button>
          </div>
        </div>
      </div>
    )
  }
}
