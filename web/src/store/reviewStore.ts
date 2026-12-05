import { create } from 'zustand'
import { getSample, getSamples, streamReview } from '@/lib/api'
import type { ReviewOptions } from '@/lib/api'
import type { Clause, Phase, Finding, ReviewResult, Sample, Step, ToolCall } from '@/lib/types'

export interface RecentDoc {
  id: string
  title: string
  text: string
  draft: string
  edits: Record<number, string>
  findings: number
  at: number
  verdict?: string
  level?: 'high' | 'medium' | 'low'
  high?: number
}

export interface EditSnapshot {
  draft: string
  edits: Record<number, string>
  label: string
}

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
  /** 最近合同（本机保存，最多 5 份） */
  recent: RecentDoc[]
  /** 修订历史，用于撤销 */
  history: EditSnapshot[]
  /** 已撤销的步骤，用于重做 */
  future: EditSnapshot[]
  /** 上次会话因超出容量只保存了正文 */
  sessionDegraded: boolean
  /** 从纸面批注跳到修订时带入的条款与选区 */
  revisionFocus: { index: number; quote: string } | null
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
  undoEdit: () => void
  redoEdit: () => void
  saveRecent: () => void
  openRecent: (id: string) => void
  removeRecent: (id: string) => void
  focusRevision: (index: number, quote?: string) => void
  reset: () => void
}

const SESSION_KEY = 'clauseguard.session.v1'
const DOCS_KEY = 'clauseguard.docs.v1'
const SESSION_LIMIT = 1_200_000
const DOCS_BYTES = 600_000
const DOCS_LIMIT = 5
const HISTORY_LIMIT = 20
const SLOW_AFTER_MS = 45_000

interface SavedSession {
  version: 1 | 2 | 3
  text: string
  result: ReviewResult | null
  checked: number[]
  draft?: string
  edits?: Record<number, string>
  history?: EditSnapshot[]
  future?: EditSnapshot[]
  degraded?: boolean
}

const emptyReview = (): Pick<ReviewState, 'phase' | 'error' | 'steps' | 'tools' | 'clauses' | 'findings' | 'result' | 'selected' | 'checked' | 'history' | 'future' | 'revisionFocus' | 'streaming' | 'slow'> => ({
  phase: 'idle',
  error: null,
  steps: [],
  tools: [],
  clauses: [],
  findings: [],
  result: null,
  selected: null,
  checked: [],
  history: [],
  future: [],
  revisionFocus: null,
  streaming: false,
  slow: false,
})

function readSession(): SavedSession | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as Partial<SavedSession> | null
    if (!data) return null
    const version = data.version
    if ((version !== 1 && version !== 2 && version !== 3) || typeof data.text !== 'string' || !data.text.trim()) return null
    if (!data.result && !data.degraded) return null
    return {
      version: 3,
      text: data.text,
      result: data.result ?? null,
      checked: Array.isArray(data.checked) ? data.checked.filter((item): item is number => typeof item === 'number') : [],
      draft: typeof data.draft === 'string' && data.draft.trim() ? data.draft : data.text,
      edits: data.edits && typeof data.edits === 'object' ? data.edits : {},
      history: Array.isArray(data.history) ? data.history.slice(-5) : [],
      future: Array.isArray(data.future) ? data.future.slice(-5) : [],
      degraded: Boolean(data.degraded),
    }
  } catch {
    return null
  }
}

type SaveMode = 'full' | 'degraded' | 'none'

function writeSession(state: Pick<ReviewState, 'text' | 'result' | 'checked' | 'draft' | 'edits' | 'history' | 'future'>): SaveMode {
  try {
    if (typeof localStorage === 'undefined') return 'none'
    if (!state.result) {
      localStorage.removeItem(SESSION_KEY)
      return 'none'
    }
    const base = {
      version: 3 as const,
      text: state.text,
      draft: state.draft,
      edits: state.edits,
      checked: state.checked,
      history: state.history.slice(-5),
      future: state.future.slice(-5),
    }
    const payload = JSON.stringify({ ...base, result: state.result })
    if (payload.length <= SESSION_LIMIT) {
      localStorage.setItem(SESSION_KEY, payload)
      return 'full'
    }
    // 报告太大：降级为只保存正文与修订稿，避免整份会话静默丢失
    const degraded = JSON.stringify({ ...base, result: null, degraded: true })
    if (degraded.length <= SESSION_LIMIT) {
      localStorage.setItem(SESSION_KEY, degraded)
      return 'degraded'
    }
    localStorage.removeItem(SESSION_KEY)
    return 'none'
  } catch {
    return 'none'
  }
}

function clearSession() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(SESSION_KEY)
  } catch {
    /* ignore */
  }
}

function readDocs(): RecentDoc[] {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(DOCS_KEY)
    if (!raw) return []
    const list = JSON.parse(raw) as RecentDoc[]
    if (!Array.isArray(list)) return []
    return list.filter((item) => item && typeof item.text === 'string' && item.text.trim()).slice(0, DOCS_LIMIT)
  } catch {
    return []
  }
}

function writeDocs(list: RecentDoc[]) {
  try {
    if (typeof localStorage === 'undefined') return
    const trimmed = list.slice(0, DOCS_LIMIT)
    const payload = JSON.stringify(trimmed)
    if (payload.length > DOCS_BYTES) {
      localStorage.setItem(DOCS_KEY, JSON.stringify(trimmed.slice(0, Math.max(1, Math.floor(trimmed.length / 2)))))
      return
    }
    localStorage.setItem(DOCS_KEY, payload)
  } catch {
    /* 配额不足时忽略 */
  }
}

/** 退出登录时清空本机合同、批注与会话 */
export function clearClientData() {
  try {
    if (typeof localStorage === 'undefined') return
    const keys: string[] = []
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (key && (key === SESSION_KEY || key === DOCS_KEY || key.startsWith('clauseguard.ink.'))) keys.push(key)
    }
    keys.forEach((key) => localStorage.removeItem(key))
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

  const persistSession = (): SaveMode => {
    const state = get()
    const mode = writeSession({
      text: state.text,
      result: state.result,
      checked: state.checked,
      draft: state.draft,
      edits: state.edits,
      history: state.history,
      future: state.future,
    })
    if (mode === 'degraded' && !state.sessionDegraded) set({ sessionDegraded: true })
    if (mode === 'full' && state.sessionDegraded) set({ sessionDegraded: false })
    return mode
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
      next = { ...next, ...emptyReview(), sessionDegraded: false, draft: next.text, edits: {} }
    }
    if (replace) set(next as ReviewState, true)
    else set(next)
  }

  return {
    ...emptyReview(),
    text: restored?.text ?? '',
    samples: [],
    phase: restored?.result ? 'done' : 'idle',
    result: restored?.result ?? null,
    clauses: restored?.result?.clauses ?? [],
    findings: restored?.result?.findings ?? [],
    steps: restored?.result?.steps ?? [],
    tools: restored?.result?.tools ?? [],
    checked: restored?.checked ?? [],
    draft: restored?.draft ?? restored?.text ?? '',
    edits: restored?.edits ?? {},
    recent: readDocs(),
    history: restored?.history ?? [],
    future: restored?.future ?? [],
    sessionDegraded: restored?.degraded ?? false,
    revisionFocus: null,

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
          history: [],
          future: [],
          selected: result.clauses.some((clause) => clause.index === state.selected) ? state.selected : null,
        }))
        persistSession()
        get().saveRecent()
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
      persistSession()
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
      const history = [...state.history, { draft: state.draft || state.text, edits: state.edits, label: `修改第 ${clauseIndex} 条` }].slice(-HISTORY_LIMIT)
      set({ draft, edits, history, future: [] })
      persistSession()
    },

    resetDraft: () => {
      const state = get()
      const history = [...state.history, { draft: state.draft, edits: state.edits, label: '重置修改' }].slice(-HISTORY_LIMIT)
      set({ draft: state.text, edits: {}, history, future: [] })
      persistSession()
    },

    undoEdit: () => {
      const state = get()
      const last = state.history[state.history.length - 1]
      if (!last) return
      const history = state.history.slice(0, -1)
      const future = [...state.future, { draft: state.draft, edits: state.edits, label: last.label }].slice(-HISTORY_LIMIT)
      set({ draft: last.draft, edits: last.edits, history, future })
      persistSession()
    },

    redoEdit: () => {
      const state = get()
      const next = state.future[state.future.length - 1]
      if (!next) return
      const future = state.future.slice(0, -1)
      const history = [...state.history, { draft: state.draft, edits: state.edits, label: next.label }].slice(-HISTORY_LIMIT)
      set({ draft: next.draft, edits: next.edits, history, future })
      persistSession()
    },

    saveRecent: () => {
      const state = get()
      if (!state.text.trim() || !state.result) return
      const title = state.text.split('\n').map((line) => line.trim()).find(Boolean)?.slice(0, 40) || '未命名合同'
      const entry: RecentDoc = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        text: state.text,
        draft: state.draft,
        edits: state.edits,
        findings: state.result.findings.length,
        at: Date.now(),
        verdict: state.result.verdict,
        level: state.result.verdict_level,
        high: state.result.stats.high_risk,
      }
      const list = [entry, ...state.recent.filter((item) => item.text !== state.text)].slice(0, DOCS_LIMIT)
      set({ recent: list })
      writeDocs(list)
    },

    openRecent: (id) => {
      const doc = get().recent.find((item) => item.id === id)
      if (!doc) return
      cancelSample()
      cancelReview()
      clearSession()
      set({ ...emptyReview(), text: doc.text, draft: doc.draft, edits: doc.edits })
    },

    removeRecent: (id) => {
      const list = get().recent.filter((item) => item.id !== id)
      set({ recent: list })
      writeDocs(list)
    },

    focusRevision: (index, quote = '') => set({ selected: index, revisionFocus: { index, quote: quote.trim() } }),

    reset: () => {
      cancelSample()
      cancelReview()
      clearSession()
      set({ ...emptyReview(), draft: '', edits: {} })
    },
  }
})
