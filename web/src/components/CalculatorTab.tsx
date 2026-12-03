import { useState } from 'react'
import { Calculator, Loader2 } from 'lucide-react'
import { callTool } from '@/lib/api'

interface PenaltyResult {
  actual_penalty: number
  actual_loss: number | null
  excess: number | null
  note: string
}

export function CalculatorTab() {
  const [rent, setRent] = useState('2000')
  const [months, setMonths] = useState('6')
  const [loss, setLoss] = useState('')
  const [data, setData] = useState<PenaltyResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const calc = async () => {
    if (loading) return
    setData(null)
    const rentValue = Number(rent)
    const monthValue = Number(months)
    const lossValue = loss.trim() ? Number(loss) : undefined
    if (!Number.isFinite(rentValue) || rentValue <= 0 || !months.trim() || !Number.isFinite(monthValue) || monthValue < 0 || (lossValue !== undefined && (!Number.isFinite(lossValue) || lossValue < 0))) {
      setError('月租金须大于 0，月数及实际损失须为非负数字')
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await callTool('penalty_calc', { monthly_rent: rentValue, penalty_months: monthValue, ...(lossValue !== undefined ? { actual_loss: lossValue } : {}) })
      setData(res as unknown as PenaltyResult)
    } catch (err) {
      setError(err instanceof Error ? err.message : '计算失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="scroll-area h-full space-y-3 p-3">
      <p className="text-[11.5px] leading-relaxed text-slate-500">
        按合同约定折算租房违约金。工具只核算金额，不判断合同条款是否有效或可调减。
      </p>
      <label className="block text-[11.5px] text-slate-400">
        月租金（元）
        <input
          type="number"
          value={rent}
          disabled={loading}
          onChange={(e) => { setRent(e.target.value); setData(null); setError(null) }}
          className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[13px] text-slate-100 outline-none focus:border-accent"
        />
      </label>
      <label className="block text-[11.5px] text-slate-400">
        约定违约金（几个月租金）
        <input
          type="number"
          value={months}
          disabled={loading}
          onChange={(e) => { setMonths(e.target.value); setData(null); setError(null) }}
          className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[13px] text-slate-100 outline-none focus:border-accent"
        />
      </label>
      <label className="block text-[11.5px] text-slate-400">
        实际损失（元，可留空）
        <input type="number" min="0" value={loss} disabled={loading} onChange={(e) => { setLoss(e.target.value); setData(null); setError(null) }} className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[13px] text-slate-100" />
      </label>
      <button className="btn-primary w-full" onClick={() => void calc()} disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}
        核算约定金额
      </button>

      {error && <p role="alert" className="text-[12px] text-risk-high">{error}</p>}

      {data && (
        <div
          className="rounded-lg border border-white/[0.07] bg-white/[0.03] p-3 text-[12.5px] leading-[1.9]"
          aria-live="polite"
        >
          <div>
            约定违约金：<b className="text-slate-100">{data.actual_penalty} 元</b>
          </div>
          {data.actual_loss === null ? <div>未提供实际损失，不作金额比较。</div> : <div>填写的实际损失：{data.actual_loss} 元 · 超出部分：{data.excess} 元</div>}
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{data.note}</p>
        </div>
      )}
    </div>
  )
}
