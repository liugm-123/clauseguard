import { describe, expect, it } from 'vitest'
import { ImportError, MAX_IMPORT_BYTES, extractDocumentText, importKind } from './importFile'

function fileOf(name: string, content: string): File {
  return new File([content], name)
}

describe('importKind', () => {
  it('按扩展名识别类型', () => {
    expect(importKind(fileOf('a.txt', ''))).toBe('text')
    expect(importKind(fileOf('a.MD', ''))).toBe('text')
    expect(importKind(fileOf('a.pdf', ''))).toBe('pdf')
    expect(importKind(fileOf('a.docx', ''))).toBe('docx')
    expect(importKind(fileOf('a.exe', ''))).toBeNull()
  })
})

describe('extractDocumentText', () => {
  it('读取 UTF-8 文本并压缩多余空行', async () => {
    const text = await extractDocumentText(fileOf('contract.txt', '第一条 租金每月 2000 元。\r\n\r\n\r\n\r\n第二条 押金 4000 元。'))
    expect(text).toBe('第一条 租金每月 2000 元。\n\n第二条 押金 4000 元。')
  })

  it('拒绝不支持的扩展名', async () => {
    await expect(extractDocumentText(fileOf('contract.exe', 'x'.repeat(40)))).rejects.toBeInstanceOf(ImportError)
  })

  it('拒绝过短内容', async () => {
    await expect(extractDocumentText(fileOf('short.txt', '太短'))).rejects.toBeInstanceOf(ImportError)
  })

  it('拒绝超过大小上限的文件', async () => {
    const big = new File(['x'], 'big.txt')
    Object.defineProperty(big, 'size', { value: MAX_IMPORT_BYTES + 1 })
    await expect(extractDocumentText(big)).rejects.toThrow(/10 MiB/)
  })
})
