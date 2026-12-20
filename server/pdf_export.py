# -*- coding: utf-8 -*-
"""服务端合同 PDF 导出（可选依赖 reportlab）。

优先嵌入系统中文字体（Noto CJK / 宋体 / 苹方），找不到时退回 Adobe CID 字体。
未安装 reportlab 时 available() 为 False，接口返回 501，前端回退浏览器打印。
"""
from __future__ import annotations

import io
import os
import re

FONT_NAME = "ClauseGuardCJK"
FONT_CANDIDATES = [
    ("/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc", 0),
    ("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 0),
    ("/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc", 0),
    ("/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc", 0),
    (r"C:\Windows\Fonts\simsun.ttc", 0),
    (r"C:\Windows\Fonts\msyh.ttc", 0),
    ("/System/Library/Fonts/Supplemental/Songti.ttc", 0),
]

CLAUSE_LINE = re.compile(r"^\s*第[一二三四五六七八九十百零〇\d]+条")

# 原 PDF 的页脚页码不应进入修订后的正式合同（含全角/半角、英文写法）
PAGE_NUMBER_LINE = re.compile(
    r"^\s*(?:"
    r"第\s*\d+\s*页(?:\s*(?:[/／、,，]?\s*)?(?:共\s*)?\d+\s*页)?"
    r"|\d+\s*[/／]\s*\d+"
    r"|(?:page|p\.?)\s*\d+(?:\s*(?:of|[/／])\s*\d+)?"
    r"|[-–—]\s*\d+\s*[-–—]"
    r")\s*$",
    re.IGNORECASE,
)


def strip_page_numbers(text: str) -> str:
    """移除 PDF 导入文本中残留的页码行（第 1 页 / 共 4 页、1/4、Page 1 of 4 等）。"""
    return "\n".join(line for line in (text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")
                     if not PAGE_NUMBER_LINE.match(line))

_font_ready: str | None = None


def available() -> bool:
    try:
        import reportlab  # noqa: F401
        return True
    except Exception:
        return False


def _register_font() -> str:
    global _font_ready
    if _font_ready:
        return _font_ready
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.cidfonts import UnicodeCIDFont
    from reportlab.pdfbase.ttfonts import TTFont

    for path, index in FONT_CANDIDATES:
        if not os.path.isfile(path):
            continue
        try:
            pdfmetrics.registerFont(TTFont(FONT_NAME, path, subfontIndex=index))
            _font_ready = FONT_NAME
            return FONT_NAME
        except Exception:
            continue
    pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
    _font_ready = "STSong-Light"
    return _font_ready


def split_blocks(text: str) -> list[dict]:
    blocks: list[dict] = []
    current: list[str] = []

    def flush() -> None:
        body = "\n".join(current).strip()
        current.clear()
        if not body:
            return
        first = body.split("\n")[0].strip()
        is_clause = bool(CLAUSE_LINE.match(first))
        blocks.append({
            "title": first if is_clause else "",
            "body": body[len(first):].strip() if is_clause else body,
            "preamble": not is_clause and len(blocks) == 0,
        })

    for line in text.split("\n"):
        if CLAUSE_LINE.match(line) and current:
            flush()
        current.append(line)
    flush()
    return blocks


def _escape(value: str) -> str:
    return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def build_pdf(text: str, title: str | None = None, notes: list[dict] | None = None, watermark: bool = True) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.pdfgen import canvas as pdfcanvas
    from reportlab.platypus import KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer

    text = strip_page_numbers(text)
    font = _register_font()
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=20 * mm,
        rightMargin=20 * mm,
        topMargin=22 * mm,
        bottomMargin=22 * mm,
        title=title or "合同文本",
        author="ClauseGuard",
        subject="合同文本（导出稿）",
    )

    title_style = ParagraphStyle("Title", fontName=font, fontSize=20, leading=30, alignment=1, spaceAfter=10 * mm, wordWrap="CJK")
    head_style = ParagraphStyle("Head", fontName=font, fontSize=12.5, leading=22, spaceBefore=6 * mm, spaceAfter=2 * mm, wordWrap="CJK")
    body_style = ParagraphStyle("Body", fontName=font, fontSize=11.5, leading=21, firstLineIndent=23, spaceAfter=1.5 * mm, wordWrap="CJK")
    plain_style = ParagraphStyle("Plain", parent=body_style, firstLineIndent=0)
    sign_style = ParagraphStyle("Sign", fontName=font, fontSize=11.5, leading=26, spaceBefore=10 * mm, wordWrap="CJK")

    blocks = split_blocks(text)
    doc_title = title or (blocks[0]["title"] if blocks and blocks[0]["title"] else "合同文本")

    story: list = [Paragraph(_escape(doc_title), title_style)]
    story.append(Paragraph("合同编号：____________　　签订地点：____________", ParagraphStyle(
        "No", fontName=font, fontSize=9.5, leading=16, textColor=(0.35, 0.35, 0.35), spaceAfter=6 * mm)))
    for block in blocks:
        if block["preamble"]:
            for line in block["body"].split("\n"):
                stripped = line.strip()
                if stripped and stripped != doc_title:
                    story.append(Paragraph(_escape(stripped), plain_style))
            continue
        if block["title"]:
            story.append(Paragraph(_escape(block["title"]), head_style))
        for line in block["body"].split("\n"):
            if line.strip():
                story.append(Paragraph(_escape(line.strip()), body_style))
        story.append(Spacer(1, 2 * mm))

    story.append(Spacer(1, 10 * mm))
    signs = [Paragraph(_escape(label), sign_style) for label in (
        "甲方（盖章）：______________________",
        "乙方（签字）：______________________",
        "签订日期：______ 年 ____ 月 ____ 日",
        "签订地点：__________________________",
    )]
    story.append(KeepTogether(signs))

    if notes:
        note_title = ParagraphStyle("NoteTitle", fontName=font, fontSize=11, leading=18, spaceBefore=4 * mm, spaceAfter=1 * mm)
        note_body = ParagraphStyle("NoteBody", parent=body_style, fontSize=9.5, leading=16, firstLineIndent=0, spaceAfter=1 * mm)
        story.append(PageBreak())
        story.append(Paragraph("附：主要修订说明", head_style))
        for item in notes[:30]:
            if not isinstance(item, dict):
                continue
            title_text = str(item.get("title") or "条款")
            story.append(Paragraph(_escape(title_text), note_title))
            story.append(Paragraph("原文：" + _escape(str(item.get("before") or "")), note_body))
            story.append(Paragraph("修订后：" + _escape(str(item.get("after") or "")), note_body))

    class NumberedCanvas(pdfcanvas.Canvas):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self._saved_pages: list[dict] = []

        def showPage(self):
            self._saved_pages.append(dict(self.__dict__))
            self._startPage()

        def save(self):
            total = len(self._saved_pages)
            for state in self._saved_pages:
                self.__dict__.update(state)
                self._draw_footer(total)
                super().showPage()
            super().save()

        def _draw_footer(self, total: int) -> None:
            width, height = A4
            if watermark:
                self.saveState()
                self.setFont(font, 58)
                self.setFillColorRGB(0.55, 0.5, 0.4)
                self.setFillAlpha(0.07)
                self.translate(width / 2, height / 2)
                self.rotate(32)
                self.drawCentredString(0, 0, "ClauseGuard 导出稿")
                self.restoreState()
            self.setFont(font, 9)
            self.setFillColorRGB(0.45, 0.45, 0.45)
            self.drawCentredString(width / 2, 12 * mm, f"第 {self._pageNumber} 页 / 共 {total} 页")
            self.setFont(font, 7.5)
            self.setFillColorRGB(0.62, 0.58, 0.5)
            self.drawRightString(width - 20 * mm, 12 * mm, "ClauseGuard · 导出稿")

    doc.build(story, canvasmaker=NumberedCanvas)
    return buffer.getvalue()
