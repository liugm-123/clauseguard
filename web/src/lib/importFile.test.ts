import { describe, expect, it } from 'vitest'
import { ImportError, MAX_IMPORT_BYTES, cleanPdfPages, extractDocumentText, importKind, sanitizeContractText } from './importFile'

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

describe('PDF 页码与重复页眉清理', () => {
  it('cleanPdfPages 删除页码行与跨页重复出现的页眉/页脚', () => {
    const pages = [
      ['房屋租赁合同', '第一条 租金', '第 1 页 / 共 4 页', '房屋租赁合同 合同编号：GLXF-2026-0825'],
      ['第二条 押金', '2.1 押金 4000 元。', '第 2 页 / 共 4 页', '房屋租赁合同 合同编号：GLXF-2026-0825'],
      ['第三条 其他', '第 3 页 / 共 4 页', '房屋租赁合同 合同编号：GLXF-2026-0825'],
      ['第四条 附则', '- 4 -', '房屋租赁合同 合同编号：GLXF-2026-0825'],
    ]
    const lines = cleanPdfPages(pages)
    expect(lines.some((line) => /第 \d+ 页|共 \d+ 页/.test(line))).toBe(false)
    expect(lines.some((line) => line.includes('合同编号'))).toBe(false)
    expect(lines).toContain('第一条 租金')
    expect(lines).toContain('第四条 附则')
  })

  it('单页里只出现一次的合同编号会被保留', () => {
    const lines = cleanPdfPages([['合同编号：GLXF-2026-0825', '第一条 租金', '第 1 页 / 共 2 页', '第二条 押金', '第 2 页 / 共 2 页']])
    expect(lines).toContain('合同编号：GLXF-2026-0825')
    expect(lines.some((line) => line.includes('第 1 页'))).toBe(false)
    expect(lines.some((line) => line.includes('第 2 页'))).toBe(false)
  })

  it('sanitizeContractText 兜底清理旧稿残留的页码与重复页眉，不改动正文', () => {
    const dirty = [
      '第一条 租金',
      '每月租金 2000 元。',
      '房屋租赁合同 合同编号：GLXF-2026-0825',
      '第 1 页 / 共 4 页',
      '第二条 押金',
      '押金 4000 元。',
      '房屋租赁合同 合同编号：GLXF-2026-0825',
      '第 2 页 / 共 4 页',
    ].join('\n')
    const clean = sanitizeContractText(dirty)
    expect(clean).not.toMatch(/第 \d+ 页/)
    expect(clean).not.toContain('房屋租赁合同 合同编号：GLXF-2026-0825')
    expect(clean).toContain('第一条 租金')
    expect(clean).toContain('每月租金 2000 元。')
    expect(clean).toContain('第二条 押金')
    expect(clean).toContain('押金 4000 元。')
  })
})
