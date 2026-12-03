# -*- coding: utf-8 -*-
"""工具层：Agent 与 MCP Server 共用同一份工具实现与 JSON Schema。

同一套工具既被 /api/review 的 Agent 直接调用（Function Calling），
也被 mcp_server.py 通过 MCP 协议暴露给外部客户端，避免两份实现漂移。
"""
from __future__ import annotations

import difflib
import os
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from retrieval import search as law_search

BASE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(BASE, "data")
TEMPLATE_NAMES = {"rental_standard": "住建部《房屋租赁合同》示范文本"}


def _law_search(args: dict) -> dict:
    query = (args.get("query") or args.get("keyword") or "").strip()
    if not query:
        raise ValueError("query 不能为空")
    hits = law_search(query, category=args.get("category") or "general",
                      top_k=int(args.get("top_k") or 3))
    return {
        "summary": f"检索「{query}」命中 {len(hits)} 条法条",
        "results": [
            {
                "law_id": h["law"]["id"],
                "law_name": h["law"]["law_name"],
                "article": h["law"]["article"],
                "scenario": h["law"]["scenario"],
                "text": h["law"]["text"],
                "score": h["score"],
                "matched_keywords": h["matched"],
            }
            for h in hits
        ],
    }


def _penalty_number(args: dict, key: str, *, positive: bool = False) -> Decimal:
    raw = args.get(key)
    if type(raw) not in (int, float):
        raise ValueError(f"{key} 必须是数字")
    value = Decimal(str(raw))
    if not value.is_finite() or value < 0 or (positive and value == 0):
        raise ValueError(f"{key} 必须是有限{'正数' if positive else '非负数'}")
    return value


def _penalty_calc(args: dict) -> dict:
    rent = _penalty_number(args, "monthly_rent", positive=True)
    months = _penalty_number(args, "penalty_months")
    loss = _penalty_number(args, "actual_loss") if "actual_loss" in args else None
    cent = Decimal("0.01")
    try:
        actual = (rent * months).quantize(cent, rounding=ROUND_HALF_UP)
        loss = loss.quantize(cent, rounding=ROUND_HALF_UP) if loss is not None else None
    except InvalidOperation as exc:
        raise ValueError("金额超出可计算范围") from exc
    excess = max(Decimal(0), actual - loss) if loss is not None else None
    summary = f"按输入折算违约金 {actual:f} 元"
    if loss is None:
        summary += "；未提供实际损失，不能比较"
    else:
        summary += f"；输入的实际损失 {loss:f} 元，超出部分 {excess:.2f} 元"
    return {
        "summary": summary,
        "actual_penalty": float(actual),
        "actual_loss": float(loss) if loss is not None else None,
        "excess": float(excess) if excess is not None else None,
        "note": "仅作金额比较，不认定违约金是否过高。依《民法典》第585条，约定违约金过分高于造成的损失的，人民法院或仲裁机构可以根据当事人的请求适当减少。",
    }


def _template_diff(args: dict) -> dict:
    text = args.get("text") or ""
    name = args.get("template") or "rental_standard"
    if name not in TEMPLATE_NAMES:
        raise ValueError(f"未知示范文本：{name}")
    path = os.path.join(DATA, "templates", f"{name}.txt")
    with open(path, encoding="utf-8") as f:
        tpl = f.read()
    diff = list(difflib.unified_diff(
        tpl.splitlines(), text.splitlines(),
        fromfile=TEMPLATE_NAMES[name], tofile="你的合同", lineterm="", n=1))
    added = sum(1 for line in diff if line.startswith("+") and not line.startswith("+++"))
    removed = sum(1 for line in diff if line.startswith("-") and not line.startswith("---"))
    return {
        "summary": f"与示范文本比对：新增 {added} 行、缺失 {removed} 行",
        "diff": diff,
        "added": added,
        "removed": removed,
        "template_name": TEMPLATE_NAMES[name],
    }


# 工具注册表：name -> (实现, MCP/Function-Calling Schema)
TOOL_SPECS: dict[str, dict] = {
    "law_search": {
        "handler": _law_search,
        "description": "在本地法条知识库中检索与合同条款相关的法律条文，返回法条 ID、名称、条号与原文。",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "要检索的条款文本或关键词，如“押金不予退还”"},
                "category": {
                    "type": "string",
                    "enum": ["rental", "internship", "tripartite", "training_loan", "general"],
                    "description": "合同类型，用于类别先验加权",
                },
                "top_k": {"type": "integer", "description": "返回条数，默认 3"},
            },
            "required": ["query"],
        },
    },
    "penalty_calc": {
        "handler": _penalty_calc,
        "description": "按月租金和约定月数折算违约金；仅在明确提供实际损失时比较金额，不判断法律上的合理性。",
        "parameters": {
            "type": "object",
            "properties": {
                "monthly_rent": {"type": "number", "exclusiveMinimum": 0, "description": "月租金（元）"},
                "penalty_months": {"type": "number", "minimum": 0, "description": "合同约定的违约金折合几个月租金"},
                "actual_loss": {"type": "number", "minimum": 0, "description": "调用方明确提供的实际损失（元）；未知则省略，不得推测"},
            },
            "required": ["monthly_rent", "penalty_months"],
        },
    },
    "template_diff": {
        "handler": _template_diff,
        "description": "把用户合同与官方示范文本逐行比对，输出统一 diff，用于发现缺失的保障条款。",
        "parameters": {
            "type": "object",
            "properties": {
                "text": {"type": "string", "description": "用户的合同全文"},
                "template": {
                    "type": "string",
                    "enum": list(TEMPLATE_NAMES.keys()),
                    "description": "对照的示范文本",
                },
            },
            "required": ["text"],
        },
    },
}


def openai_tools() -> list[dict]:
    """转换为 OpenAI / DeepSeek Function Calling 所需的 tools 数组。"""
    return [
        {
            "type": "function",
            "function": {
                "name": name,
                "description": spec["description"],
                "parameters": spec["parameters"],
            },
        }
        for name, spec in TOOL_SPECS.items()
    ]


def mcp_tools() -> list[dict]:
    """转换为 MCP tools/list 的响应结构。"""
    return [
        {
            "name": name,
            "description": spec["description"],
            "inputSchema": spec["parameters"],
        }
        for name, spec in TOOL_SPECS.items()
    ]


def call_tool(name: str, args: dict) -> dict:
    """统一调用入口；未知工具或参数错误抛 ValueError，由上层转成工具错误结果。"""
    spec = TOOL_SPECS.get(name)
    if not spec:
        raise ValueError(f"未知工具：{name}")
    return spec["handler"](args or {})


def resolve(name: str, args: dict) -> dict:
    """便于 MCP 层返回 {ok, data|error}。"""
    try:
        return {"ok": True, "data": call_tool(name, args)}
    except Exception as exc:  # 工具级异常不打断整条链路
        return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
