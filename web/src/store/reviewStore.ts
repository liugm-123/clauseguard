import { create } from 'zustand'
import { getSample, getSamples, streamReview } from '@/lib/api'
import type { ReviewOptions } from '@/lib/api'
import type { Clause, Phase, Finding, ReviewResult, Sample, Step, ToolCall } from '@/lib/types'

interface ReviewState {
  text: string
  phase: Phase
  error: string | null
  samples: Sample[]
  steps: Step[]
  tools: ToolCall[]
  clauses: Clause[]
  findings: Finding[]
  result: ReviewResult | null
  selected: number | null
  /** 已完成事件的时间戳，用于进度动画 */
  streaming: boolean
  setText: (text: string) => void
  loadSamples: () => Promise<void>
  loadSample: (id: string) => Promise<void>
  runReview: (options?: ReviewOptions) => Promise<void>
  select: (clauseIndex: number | null) => void
  reset: () => void
}

const emptyReview = (): Pick<ReviewState, 'phase' | 'error' | 'steps' | 'tools' | 'clauses' | 'findings' | 'result' | 'selected' | 'streaming'> => ({
  phase: 'idle',
  error: null,
  steps: [],
  tools: [],
  clauses: [],
  findings: [],
  result: null,
  selected: null,
  streaming: false,
})

export const useReviewStore = create<ReviewState>((set, get, store) => {
  let reviewRequest: AbortController | null = null
  let sampleRequest: AbortController | null = null

  const cancelReview = () => {
    const request = reviewRequest
    reviewRequest = null
    request?.abort()
  }

  const cancelSample = () => {
    const request = sampleRequest
    sampleRequest = null
    request?.abort()
  }

  store.setState = (
    partial: Partial<ReviewState> | ((state: ReviewState) => Partial<ReviewState>),
    replace?: boolean,
  ) => {
    let next = typeof partial === 'function' ? partial(get()) : partial
    if (next.text !== undefined && next.text !== get().text) {
      cancelSample()
      cancelReview()
      next = { ...next, ...emptyReview() }
    }
    if (replace) set(next as ReviewState, true)
    else set(next)
  }

  return {
    ...emptyReview(),
    text: '',
    samples: [],

    setText: (text) => store.setState({ text }),

    loadSamples: async () => {
      try {
        const samples = await getSamples()
        set({ samples })
      } catch {
        set({ samples: [] })
      }
    },

    loadSample: async (id) => {
      cancelSample()
      cancelReview()
      const request = new AbortController()
      sampleRequest = request
      set(emptyReview())
      try {
        if (request.signal.aborted) return
        const text = await getSample(id, request.signal)
        if (sampleRequest === request) set({ text })
      } catch (err) {
        if (sampleRequest === request) {
          set({ error: err instanceof Error ? err.message : '示例载入失败' })
        }
      } finally {
        if (sampleRequest === request) sampleRequest = null
      }
    },

    runReview: async (options) => {
      if (reviewRequest || sampleRequest) return
      const text = get().text.trim()
      const count = Array.from(text).length
      if (count < 20 || count > 20000) {
        set({ error: count < 20 ? '请粘贴至少 20 个字符的合同正文，或载入示例合同' : '合同正文超过 20,000 个字符，请分段审查' })
        return
      }
      const request = new AbortController()
      reviewRequest = request
      set({ ...emptyReview(), phase: 'reviewing', streaming: true })
      const isCurrent = () => reviewRequest === request
      const completion: { result?: ReviewResult; done?: boolean } = {}

      try {
        if (!isCurrent()) return
        await streamReview(text, {
          onStep: (step) => {
            if (!isCurrent()) return
            set((state) => {
              const index = state.steps.findIndex((s) => s.id === step.id)
              const steps = [...state.steps]
              if (index >= 0) steps[index] = step
              else steps.push(step)
              return { steps }
            })
          },
          onTool: (tool) => {
            if (isCurrent()) set((state) => ({ tools: [...state.tools, tool] }))
          },
          onClauses: (clauses) => {
            if (isCurrent()) set({ clauses })
          },
          onFinding: (finding) => {
            if (!isCurrent()) return
            set((state) => ({
              findings: state.findings.some((f) => f.clause_index === finding.clause_index)
                ? state.findings.map((f) => (f.clause_index === finding.clause_index ? finding : f))
                : [...state.findings, finding],
            }))
          },
          onResult: (result) => { completion.result = result },
          onDone: () => { completion.done = true },
          onError: (message) => { throw new Error(message) },
        }, request.signal, options)

        if (!isCurrent()) return
        const { result, done } = completion
        if (!done || !result) throw new Error('审查未返回完整报告，请重试')
        set((state) => ({
          phase: 'done',
          streaming: false,
          result,
          clauses: result.clauses,
          findings: result.findings,
          steps: result.steps,
          tools: result.tools,
          selected: result.clauses.some((clause) => clause.index === state.selected) ? state.selected : null,
        }))
      } catch (err) {
        if (isCurrent()) {
          set({
            ...emptyReview(),
            phase: 'error',
            error: err instanceof Error ? err.message : '审查失败，请稍后重试',
          })
        }
      } finally {
        if (isCurrent()) reviewRequest = null
      }
    },

    select: (clauseIndex) => set({ selected: clauseIndex }),

    reset: () => {
      cancelSample()
      cancelReview()
      set(emptyReview())
    },
  }
})
