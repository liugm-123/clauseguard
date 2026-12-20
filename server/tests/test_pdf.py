# -*- coding: utf-8 -*-
"""PDF 导出：不触网，验证分块与文件结构。"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pdf_export  # noqa: E402


class PdfExportTest(unittest.TestCase):
    def test_split_blocks(self):
        blocks = pdf_export.split_blocks(
            "房屋租赁合同\n\n出租方：王某\n\n第一条 租金\n每月 2000 元。\n\n第二条 押金\n押金 4000 元。"
        )
        self.assertTrue(blocks[0]["preamble"])
        self.assertEqual(blocks[1]["title"], "第一条 租金")
        self.assertEqual(blocks[2]["title"], "第二条 押金")

    def test_build_pdf(self):
        if not pdf_export.available():
            self.skipTest("未安装 reportlab")
        data = pdf_export.build_pdf(
            "房屋租赁合同\n\n第一条 租金\n每月租金 2000 元。\n第二条 押金\n押金 4000 元，退房时退还。",
            "房屋租赁合同",
        )
        self.assertTrue(data.startswith(b"%PDF"))
        self.assertGreater(len(data), 1500)

    def test_strip_page_numbers(self):
        dirty = "合同\n第一条 租金\n每月 2000 元。\n第 1 页 / 共 2 页\n第二条 押金\n押金 4000 元。\n- 2 -\nPage 2 of 2"
        cleaned = pdf_export.strip_page_numbers(dirty)
        self.assertNotIn("第 1 页", cleaned)
        self.assertNotIn("- 2 -", cleaned)
        self.assertNotIn("Page 2 of 2", cleaned)
        self.assertIn("第一条 租金", cleaned)
        self.assertIn("每月 2000 元。", cleaned)

    def test_build_pdf_with_notes(self):
        if not pdf_export.available():
            self.skipTest("未安装 reportlab")
        data = pdf_export.build_pdf(
            "合同\n第一条 租金\n每月 2000 元。",
            "合同",
            notes=[{"title": "第一条 租金", "before": "每月 2000 元", "after": "每月 2000 元，按月支付。"}],
        )
        self.assertTrue(data.startswith(b"%PDF"))
        self.assertGreater(len(data), 2000)


if __name__ == "__main__":
    unittest.main()
