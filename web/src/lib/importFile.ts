/**
 * 本地合同文件解析：TXT / Markdown / PDF / DOCX。
 * 全部在浏览器内完成，不上传文件；重依赖（pdf.js、mammoth）按需动态加载。
 */

export const IMPORT_ACCEPT = '.txt,.md,.markdown,.pdf,.docx,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024

export class ImportError extends Error {}

const TEXT_EXT = /\.(txt|md|markdown)$/i
const PDF_EXT = /\.pdf$/i
const DOCX_EXT = /\.docx$/i

const CJK = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/

function isCjkChar(char: string | undefined): boolean {
  return !!char && CJK.test(char)
}

export function importKind(file: File): 'text' | 'pdf' | 'docx' | null {
  if (TEXT_EXT.test(file.name)) return 'text'
  if (PDF_EXT.test(file.name)) return 'pdf'
  if (DOCX_EXT.test(file.name)) return 'docx'
  return null
}

async function readArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer()
  return await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(new Error('read failed'))
    reader.readAsArrayBuffer(file)
  })
}

function decodeText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  let content: string
  try {
    content = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    throw new ImportError('文件编码无效或不受支持，请另存为 UTF-8 后重试')
  }
  if (Array.from(content).some((char) => {
    const code = char.charCodeAt(0)
    return (code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159)
  })) {
    throw new ImportError('文件包含非文本控制字符，请确认是 TXT 或 Markdown 文件，并以 UTF-8 另存后重试')
  }
  return content
}

async function extractPdf(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

  const task = pdfjs.getDocument({ data: new Uint8Array(await readArrayBuffer(file)), isEvalSupported: false })
  const doc = await task.promise
  const pages: string[] = []
  try {
    for (let index = 1; index <= doc.numPages; index += 1) {
      const page = await doc.getPage(index)
      const content = await page.getTextContent()
      let line = ''
      let previous = ''
      for (const item of content.items) {
        if (!('str' in item)) continue
        const text = item.str
        if (text) {
          if (line && !isCjkChar(previous) && !isCjkChar(text[0]) && !/\s$/.test(line)) line += ' '
          line += text
          previous = text[text.length - 1] ?? ''
        }
        if (item.hasEOL) {
          pages.push(line.trimEnd())
          line = ''
          previous = ''
        }
      }
      if (line.trim()) pages.push(line.trimEnd())
      page.cleanup()
    }
  } finally {
    await doc.destroy().catch(() => undefined)
  }
  return pages.join('\n')
}

async function extractDocx(file: File): Promise<string> {
  const mammoth = await import('mammoth')
  const result = await mammoth.extractRawText({ arrayBuffer: await readArrayBuffer(file) })
  return result.value
}

function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function extractDocumentText(file: File): Promise<string> {
  const kind = importKind(file)
  if (!kind) {
    throw new ImportError('暂只支持 TXT、Markdown、PDF 和 DOCX 文件')
  }
  if (file.size > MAX_IMPORT_BYTES) {
    throw new ImportError('文件超过 10 MiB，请拆分后再导入')
  }

  let raw: string
  try {
    raw = kind === 'text' ? decodeText(await readArrayBuffer(file))
      : kind === 'pdf' ? await extractPdf(file)
        : await extractDocx(file)
  } catch (err) {
    if (err instanceof ImportError) throw err
    if (kind === 'pdf') {
      throw new ImportError('PDF 解析失败：文件可能已加密或损坏。可另存为 PDF 后重试，或改用「照片识别」')
    }
    if (kind === 'docx') {
      throw new ImportError('DOCX 解析失败：文件可能已损坏，请另存为 .docx 后重试')
    }
    throw new ImportError('无法读取该文件，请重试')
  }

  const text = normalize(raw)
  if (text.length < 20) {
    throw new ImportError(kind === 'pdf'
      ? '这份 PDF 没有可提取的文字层（多为扫描件），请改用「照片识别」或直接粘贴正文'
      : '文件没有可导入的正文')
  }
  return text
}
