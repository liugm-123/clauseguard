import type { Clause, Finding, ReviewResult, Sample, Step, ToolCall } from './types'

const JSON_HEADERS = { 'Content-Type': 'application/json' }

function statusMessage(status: number): string {
  if (status === 429) return '请求太频繁了，请等一分钟再试'
  if (status === 502 || status === 503 || status === 504) {
    return '服务正在启动或繁忙（免费实例冷启动约 20~60 秒），请稍后重试'
  }
  if (status === 413) return '内容超出长度限制，请拆分后再试'
  return `请求失败（HTTP ${status}）`
}

/** 统一处理网络层错误：fetch 直接抛 TypeError 时给出可操作的中文提示。 */
async function request(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new Error('无法连接审查服务：请确认服务已启动；免费托管实例冷启动约 20~60 秒，请稍后重试')
  }
}

async function readError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string }
    return data.error || statusMessage(res.status)
  } catch {
    return statusMessage(res.status)
  }
}

export async function getSamples(): Promise<Sample[]> {
  const res = await request('/api/samples')
  if (!res.ok) throw new Error(await readError(res))
  return (await res.json()) as Sample[]
}

export async function getSample(name: string, signal?: AbortSignal): Promise<string> {
  const res = await request(`/api/sample?name=${encodeURIComponent(name)}`, { signal })
  if (!res.ok) throw new Error(await readError(res))
  const data = (await res.json()) as { text: string }
  return data.text
}

export async function visionExtract(image: string): Promise<string> {
  const res = await request('/api/vision_extract', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ image }),
  })
  if (!res.ok) throw new Error(await readError(res))
  const data = (await res.json()) as { text: string }
  return data.text
}

export interface ToolResult {
  summary: string
  [key: string]: unknown
}

export interface ReviseRequest {
  text: string
  scenario: string
  advice?: string
  category_name?: string
}

export interface ReviseResult {
  revised: string
  note: string
  cached?: boolean
  usage?: { prompt_tokens?: number; completion_tokens?: number }
  elapsed_ms?: number
}

export async function reviseClause(body: ReviseRequest & { nocache?: boolean }): Promise<ReviseResult> {
  const res = await request('/api/revise', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(await readError(res))
  return (await res.json()) as ReviseResult
}

export interface RevisionNote {
  title: string
  before: string
  after: string
}

export async function exportContractPdf(text: string, title?: string, notes?: RevisionNote[]): Promise<Blob> {
  const res = await request('/api/export/pdf', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ text, title, notes }),
  })
  if (!res.ok) throw new Error(await readError(res))
  return await res.blob()
}

export async function callTool(name: string, args: Record<string, unknown>) {
  const res = await request(`/api/tools/${name}`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(args),
  })
  if (!res.ok) throw new Error(await readError(res))
  return (await res.json()) as ToolResult
}

/* -------------------------------------------------------------------------- */
/* SSE 解析：fetch + ReadableStream，逐帧回调，避免 EventSource 无法 POST 的限制 */
/* -------------------------------------------------------------------------- */

interface SseHandlers {
  onStep?: (step: Step) => void
  onTool?: (tool: ToolCall) => void
  onClauses?: (clauses: Clause[]) => void
  onFinding?: (finding: Finding) => void
  onResult?: (result: ReviewResult) => void
  onDone?: (payload: unknown) => void
  onError?: (message: string) => void
}

async function consumeSse(
  url: string,
  body: unknown,
  onEvent: (event: string, data: string) => void,
  interrupted: string,
  signal?: AbortSignal,
) {
  const res = await request(url, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok) throw new Error(await readError(res))
  if (!res.body) throw new Error(interrupted)

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let event = 'message'
  let dataLines: string[] = []

  try {
    for (;;) {
      signal?.throwIfAborted()
      const { value, done } = await reader.read().catch(() => {
        signal?.throwIfAborted()
        throw new Error(interrupted)
      })
      signal?.throwIfAborted()
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true })
      const lineBreak = /\r\n|\r|\n/g
      let start = 0
      for (let match = lineBreak.exec(buffer); match; match = lineBreak.exec(buffer)) {
        if (!done && match[0] === '\r' && lineBreak.lastIndex === buffer.length) break
        const line = buffer.slice(start, match.index)
        start = lineBreak.lastIndex
        if (!line) {
          if (dataLines.length) {
            signal?.throwIfAborted()
            onEvent(event, dataLines.join('\n'))
            if (event === 'done' || event === 'error') return
          }
          event = 'message'
          dataLines = []
          continue
        }
        const separator = line.indexOf(':')
        const field = separator < 0 ? line : line.slice(0, separator)
        const data = separator < 0 ? '' : line.slice(separator + 1).replace(/^ /, '')
        if (field === 'event') event = data
        else if (field === 'data') dataLines.push(data)
      }
      if (done) throw new Error(interrupted)
      buffer = buffer.slice(start)
    }
  } finally {
    void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

function errorMessage(payload: unknown, fallback: string) {
  if (typeof payload === 'string') return payload || fallback
  const message = (payload as { message?: unknown } | null)?.message
  return typeof message === 'string' && message ? message : fallback
}

function dispatchError(data: string, fallback: string, onError?: (message: string) => void) {
  let payload: unknown = data
  try {
    payload = JSON.parse(data)
  } catch {
    payload = data
  }
  const message = errorMessage(payload, fallback)
  if (onError) onError(message)
  else throw new Error(message)
}

export interface ReviewOptions {
  allowAI?: boolean
}

export async function streamReview(text: string, handlers: SseHandlers, signal?: AbortSignal, options?: ReviewOptions) {
  await consumeSse('/api/review/stream', { text, allow_ai: options?.allowAI === true }, (event, data) => {
    switch (event) {
      case 'step':
        handlers.onStep?.(JSON.parse(data) as Step)
        break
      case 'tool':
        handlers.onTool?.(JSON.parse(data) as ToolCall)
        break
      case 'clauses':
        handlers.onClauses?.(JSON.parse(data) as Clause[])
        break
      case 'finding':
        handlers.onFinding?.(JSON.parse(data) as Finding)
        break
      case 'result':
        handlers.onResult?.(JSON.parse(data) as ReviewResult)
        break
      case 'done':
        handlers.onDone?.(JSON.parse(data))
        break
      case 'error':
        dispatchError(data, '审查失败', handlers.onError)
        break
      default:
        break
    }
  }, '审查连接提前中断，未收到完整报告，请重试', signal)
}

interface LetterPayload {
  category_name: ReviewResult['category_name']
  engine_mode: ReviewResult['engine_mode']
  allow_ai?: boolean
  findings: (Pick<Finding, 'clause_title' | 'advice' | 'risk_level_name'> & {
    citations: Pick<Finding['citations'][number], 'law_name' | 'article'>[]
  })[]
}

interface LetterHandlers {
  onToken?: (text: string) => void
  onDone?: (mode: 'llm' | 'template') => void
  onError?: (message: string) => void
}

export async function streamLetterTokens(body: LetterPayload, handlers: LetterHandlers, signal?: AbortSignal) {
  await consumeSse('/api/letter/stream', {
    ...body,
    allow_ai: body.engine_mode === 'llm' && body.allow_ai === true,
  }, (event, data) => {
    if (event === 'token') {
      const payload = JSON.parse(data) as { text?: string } | null
      if (typeof payload?.text === 'string') handlers.onToken?.(payload.text)
    } else if (event === 'done') {
      const payload = JSON.parse(data) as { mode?: string } | null
      if (payload?.mode !== 'llm' && payload?.mode !== 'template') throw new Error('协商函生成模式无效，请重试')
      handlers.onDone?.(payload.mode)
    } else if (event === 'error') {
      dispatchError(data, '生成失败', handlers.onError)
    }
  }, '协商函生成中断，未收到完整内容，请关闭后重试', signal)
}

export const streamLetter = streamLetterTokens

export type { Clause, Finding, ReviewResult, Sample, Step, ToolCall }
