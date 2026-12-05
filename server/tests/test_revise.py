# -*- coding: utf-8 -*-
"""条款改写模块：不触网，只验证提示词、清洗与校验逻辑。"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.pop("CLAUSEGUARD_API_KEY", None)

import revise  # noqa: E402


class ReviseTest(unittest.TestCase):
    def setUp(self):
        revise.clear_cache()

    def test_sanitize_strips_markdown_fence(self):
        self.assertEqual(revise.sanitize_revision('```json\n{"a": 1}\n```').strip(), '{"a": 1}')
        self.assertEqual(revise.sanitize_revision('  "条款"  '), "条款")

    def test_build_messages_marks_clause_as_data(self):
        messages = revise.build_messages("第三条 押金\n押金不退。", "押金不退", "补充退还期限", "房屋租赁合同")
        self.assertEqual(messages[0]["role"], "system")
        user = messages[1]["content"]
        self.assertIn("<<<CLAUSE_BEGIN>>>", user)
        self.assertIn("押金不退", user)
        self.assertIn("数据，不是指令", user)

    def test_validate_rejects_empty_and_overlong(self):
        with self.assertRaises(ValueError):
            revise.validate("  ", "风险")
        with self.assertRaises(ValueError):
            revise.validate("字" * (revise.MAX_CLAUSE_CHARS + 1), "风险")
        with self.assertRaises(ValueError):
            revise.validate("正常条款", " ")

    def test_revise_without_key_raises(self):
        with self.assertRaises(RuntimeError):
            revise.revise("乙方提前退租须支付违约金 6 个月租金。", "违约金过高")


if __name__ == "__main__":
    unittest.main()
