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
  /** 修订稿：与原文分离，避免编辑时立刻丢失审查结果 */
  draft: string
  edits: Record<number, string>
  /** 人工核对过的条款序号（只影响清单，不影响风险等级） */
  checked: number[]
  /** 已完成事件的时间戳，用于进度动画 */
  streaming: boolean
  /** 长时间没有收到任何事件时给出提示（免费托管有 60 秒请求上限） */
  slow: boolean
  setText: (text: string) => void
  loadSamples: () => Promise<void>
  loadSample: (id: string) => Promise<void>
  runReview: (options?: ReviewOptions) => Promise<void>
  select: (clauseIndex: number | null) => void
  toggleChecked: (clauseIndex: number) => void
  applyEdit: (clauseIndex: number, text: string) => void
  resetDraft: () => void
  reset: () => void
}

const SESSION_KEY = 'clauseguard.session.v1'
const SESSION_LIMIT = 1_200_000
const SLOW_AFTER_MS = 45_000

interface SavedSession {
  version: 1 | 2
  text: string
  result: ReviewResult
  checked: number[]
  draft?: string
  edits?: Record<number, string>
}

const emptyReview = (): Pick<ReviewState, 'phase' | 'error' | 'steps' | 'tools' | 'clauses' | 'findings' | 'result' | 'selected' | 'checked' | 'streaming' | 'slow'> => ({
  phase: 'idle',
  error: null,
  steps: [],
  tools: [],
  clauses: [],
  findings: [],
  result: null,
  selected: null,
  checked: [],
  streaming: false,
  slow: false,
})

function readSession(): SavedSession | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as Partial<SavedSession> | null
    if ((data?.version !== 1 && data?.version !== 2) || typeof data.text !== 'string' || !data.text.trim() || !data.result) return null
    return {
      version: 2,
      text: data.text,
      result: data.result,
      checked: Array.isArray(data.checked) ? data.checked.filter((item): item is number => typeof item === 'number') : [],
      draft: typeof data.draft === 'string' && data.draft.trim() ? data.draft : data.text,
      edits: data.edits && typeof data.edits === 'object' ? data.edits : {},
    }
  } catch {
    return null
  }
}

function writeSession(state: Pick<ReviewState, 'text' | 'result' | 'checked' | 'draft' | 'edits'>) {
  try {
    if (typeof localStorage === 'undefined') return
    if (!state.result) {
      localStorage.removeItem(SESSION_KEY)
      return
    }
    const payload = JSON.stringify({
      version: 2,
      text: state.text,
      result: state.result,
      checked: state.checked,
      draft: state.draft,
      edits: state.edits,
    })
    if (payload.length > SESSION_LIMIT) {
      localStorage.removeItem(SESSION_KEY)
      return
    }
    localStorage.setItem(SESSION_KEY, payload)
  } catch {
    /* 隐私模式或配额不足时静默失败，不影响主流程 */
  }
}

function clearSession() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(SESSION_KEY)
  } catch {
    /* ignore */
  }
}

const restored = readSession()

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
      clearSession()
      next = { ...next, ...emptyReview(), draft: next.text, edits: {} }
    }
    if (replace) set(next as ReviewState, true)
    else set(next)
  }

  return {
    ...emptyReview(),
    text: restored?.text ?? '',
    samples: [],
    phase: restored ? 'done' : 'idle',
    result: restored?.result ?? null,
    clauses: restored?.result?.clauses ?? [],
    findings: restored?.result?.findings ?? [],
    steps: restored?.result?.steps ?? [],
    tools: restored?.result?.tools ?? [],
    checked: restored?.checked ?? [],
    draft: restored?.draft ?? restored?.text ?? '',
    edits: restored?.edits ?? {},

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
        if (sampleRequest === request) set({ text, draft: text, edits: {} })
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
      clearSession()
      set({ ...emptyReview(), phase: 'reviewing', streaming: true })
      const isCurrent = () => reviewRequest === request
      const completion: { result?: ReviewResult; done?: boolean } = {}

      let lastActivity = Date.now()
      const touch = () => {
        lastActivity = Date.now()
        if (get().slow) set({ slow: false })
      }
      const slowTimer = typeof window === 'undefined'
        ? null
        : window.setInterval(() => {
          if (!isCurrent()) return
          if (!get().slow && Date.now() - lastActivity > SLOW_AFTER_MS) set({ slow: true })
        }, 5_000)

      try {
        if (!isCurrent()) return
        await streamReview(text, {
          onStep: (step) => {
            if (!isCurrent()) return
            touch()
            set((state) => {
              const index = state.steps.findIndex((s) => s.id === step.id)
              const steps = [...state.steps]
              if (index >= 0) steps[index] = step
              else steps.push(step)
              return { steps }
            })
          },
          onTool: (tool) => {
            if (!isCurrent()) return
            touch()
            set((state) => ({ tools: [...state.tools, tool] }))
          },
          onClauses: (clauses) => {
            if (!isCurrent()) return
            touch()
            set({ clauses })
          },
          onFinding: (finding) => {
            if (!isCurrent()) return
            touch()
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
          slow: false,
          result,
          clauses: result.clauses,
          findings: result.findings,
          steps: result.steps,
          tools: result.tools,
          draft: state.text,
          edits: {},
          selected: result.clauses.some((clause) => clause.index === state.selected) ? state.selected : null,
        }))
        writeSession({ text: get().text, result, checked: get().checked, draft: get().text, edits: {} })
      } catch (err) {
        if (isCurrent()) {
          set({
            ...emptyReview(),
            phase: 'error',
            error: err instanceof Error ? err.message : '审查失败，请稍后重试',
          })
          clearSession()
        }
      } finally {
        if (slowTimer !== null) window.clearInterval(slowTimer)
        if (isCurrent()) reviewRequest = null
      }
    },

    select: (clauseIndex) => set({ selected: clauseIndex }),

    toggleChecked: (clauseIndex) => {
      const checked = get().checked.includes(clauseIndex)
        ? get().checked.filter((item) => item !== clauseIndex)
        : [...get().checked, clauseIndex]
      set({ checked })
      writeSession({ text: get().text, result: get().result, checked, draft: get().draft, edits: get().edits })
    },

    applyEdit: (clauseIndex, text) => {
      const state = get()
      const clause = state.result?.clauses.find((item) => item.index === clauseIndex)
      const previous = state.edits[clauseIndex]
      const source = previous ?? clause?.text ?? ''
      let draft = state.draft || state.text
      if (source && draft.includes(source)) draft = draft.replace(source, text)
      else draft = `${draft.trimEnd()}\n\n${text}`
      const edits = { ...state.edits, [clauseIndex]: text }
      set({ draft, edits })
      writeSession({ text: state.text, result: state.result, checked: state.checked, draft, edits })
    },

    resetDraft: () => {
      const state = get()
      set({ draft: state.text, edits: {} })
      writeSession({ text: state.text, result: state.result, checked: state.checked, draft: state.text, edits: {} })
    },

    reset: () => {
      cancelSample()
      cancelReview()
      clearSession()
      set({ ...emptyReview(), draft: '', edits: {} })
    },
  }
})
