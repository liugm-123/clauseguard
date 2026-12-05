/** 用隐藏 iframe 打印，避免 window.open 被弹窗拦截（移动端常见）。 */
export function printHtml(html: string): boolean {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(iframe)

  const frameWindow = iframe.contentWindow
  const doc = frameWindow?.document
  if (!frameWindow || !doc) {
    iframe.remove()
    return false
  }

  doc.open()
  doc.write(html)
  doc.close()

  const cleanup = () => window.setTimeout(() => iframe.remove(), 800)
  frameWindow.addEventListener('afterprint', cleanup, { once: true })
  window.setTimeout(() => {
    try {
      frameWindow.focus()
      frameWindow.print()
    } catch {
      /* 交给用户手动打印 */
    }
    window.setTimeout(() => iframe.remove(), 60_000)
  }, 350)
  return true
}
