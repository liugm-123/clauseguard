import { Check } from 'lucide-react'
import clsx from 'clsx'

export type WorkspaceStep = 'input' | 'report' | 'paper' | 'revise'

const STEPS: Array<{ key: WorkspaceStep; label: string; hint: string }> = [
  { key: 'input', label: '录入合同', hint: '粘贴或导入' },
  { key: 'report', label: '风险报告', hint: '逐条核对' },
  { key: 'paper', label: '纸质批注', hint: '红笔圈画' },
  { key: 'revise', label: '合同修订', hint: '改写导出' },
]

const ORDER: WorkspaceStep[] = STEPS.map((step) => step.key)

export function Stepper({ current, onSelect, hasText, hasResult }: {
  current: WorkspaceStep
  onSelect: (step: WorkspaceStep) => void
  hasText: boolean
  hasResult: boolean
}) {
  const currentIndex = ORDER.indexOf(current)
  return (
    <nav aria-label="审查流程" className="stepper no-print">
      {STEPS.map((step, index) => {
        const disabled = step.key !== 'input' && (!hasText || (step.key === 'report' && !hasResult))
        const reason = disabled ? (hasText ? '请先完成一次审查' : '请先载入合同') : undefined
        const done = index < currentIndex && !disabled
        const active = step.key === current
        return (
          <div key={step.key} className="stepper-item">
            <button
              type="button"
              className={clsx('stepper-button', active && 'stepper-active', done && 'stepper-done')}
              aria-current={active ? 'step' : undefined}
              aria-disabled={disabled || undefined}
              title={reason}
              disabled={disabled}
              onClick={() => onSelect(step.key)}
            >
              <span className="stepper-index" aria-hidden="true">
                {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
              </span>
              <span className="stepper-text">
                <span className="stepper-label">{step.label}</span>
                <span className="stepper-hint">{step.hint}</span>
              </span>
            </button>
            {index < STEPS.length - 1 && <span className={clsx('stepper-line', index < currentIndex && 'stepper-line-done')} aria-hidden="true" />}
          </div>
        )
      })}
    </nav>
  )
}
