/** 轻量前端错误上报：只发消息与位置，不含合同内容；同一错误每分钟最多一次。 */
const ENDPOINT = '/api/client_error'
const seen = new Map<string, number>()

export function reportError(error: unknown, context = 'ui'): void {
  try {
    const message = (error instanceof Error ? error.message : String(error ?? '')).trim()
    if (!message) return
    const now = Date.now()
    const last = seen.get(message) ?? 0
    if (now - last < 60_000) return
    seen.set(message, now)
    if (seen.size > 50) seen.clear()
    const payload = {
      message: message.slice(0, 300),
      context: context.slice(0, 120),
      url: typeof location === 'undefined' ? '' : location.pathname.slice(0, 160),
    }
    void fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    /* 上报失败不影响主流程 */
  }
}
