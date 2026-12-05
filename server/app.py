# -*- coding: utf-8 -*-
"""契约哨兵 ClauseGuard HTTP 服务（Python 标准库，零第三方依赖）。

路由：
  GET  /                          前端单页（web/dist，构建后由本服务托管）
  GET  /api/health                健康检查
  GET  /api/samples               示例合同列表
  GET  /api/sample?name=rental_toxic
  POST /api/review                合同审查（一次性 JSON，供测试与降级使用）
  POST /api/review/stream         合同审查（SSE：step / tool / finding / result）
  POST /api/letter/stream         协商函流式生成（SSE token）
  POST /api/vision_extract        合同照片 → 文字（GLM-4V）
  GET  /api/tools                 工具清单（MCP tools/list 的 HTTP 镜像）
  POST /api/tools/<name>          直接调用工具
  POST /api/mcp                   MCP JSON-RPC 2.0 over HTTP
"""
from __future__ import annotations

import gzip
import json
import os
import sys
import threading
import time
import uuid

from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, quote

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import engine  # noqa: E402
import guards  # noqa: E402
import llm  # noqa: E402
import pdf_export  # noqa: E402
import revise  # noqa: E402
import tools  # noqa: E402

BASE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(BASE, "data")
DIST = os.path.abspath(os.path.join(BASE, "..", "web", "dist"))
STATIC = os.path.join(BASE, "static")   # 无构建的兜底页面

MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".map": "application/json; charset=utf-8",
}

SAMPLE_NAMES = {
    "rental_toxic": "房屋租赁合同（陷阱示例）",
    "internship_toxic": "实习协议（无薪 / 工伤免责）",
    "training_loan_toxic": "培训班协议（培训贷示例）",
    "tripartite_toxic": "三方就业协议（违约金 / 空白条款）",
}

# 可压缩的静态类型（SSE 与图片不参与）
COMPRESSIBLE = {".html", ".js", ".mjs", ".css", ".svg", ".json", ".txt", ".md", ".map"}
MIN_GZIP_BYTES = 1024

# 静态文件缓存：绝对路径 -> (mtime, 原始内容, gzip 内容)
_STATIC_CACHE: dict[str, tuple[float, bytes, bytes | None]] = {}
_STATIC_LOCK = threading.Lock()

# 按来源 IP 的滑动窗口限流，避免公网部署后被刷爆模型额度
RATE_WINDOW_SECONDS = 60.0
RATE_LIMIT = max(0, int(os.environ.get("CLAUSEGUARD_RATE_LIMIT", "60")))
_RATE_HITS: dict[str, deque[float]] = defaultdict(deque)
_RATE_LOCK = threading.Lock()


def client_ip(handler) -> str:
    forwarded = handler.headers.get("X-Forwarded-For") or ""
    if forwarded:
        return forwarded.split(",")[0].strip()
    return handler.client_address[0]


def rate_limited(handler) -> bool:
    """返回 True 表示超出窗口限额。设为 0 可关闭限流。"""
    if RATE_LIMIT <= 0:
        return False
    now = time.monotonic()
    key = client_ip(handler)
    with _RATE_LOCK:
        hits = _RATE_HITS[key]
        while hits and now - hits[0] > RATE_WINDOW_SECONDS:
            hits.popleft()
        if len(hits) >= RATE_LIMIT:
            return True
        hits.append(now)
        if len(_RATE_HITS) > 4096:
            for stale in [k for k, v in _RATE_HITS.items() if not v]:
                _RATE_HITS.pop(stale, None)
    return False


def load_static(path: str) -> tuple[bytes, bytes | None]:
    """读取静态文件，按 mtime 缓存，并预压缩 gzip。"""
    mtime = os.path.getmtime(path)
    with _STATIC_LOCK:
        cached = _STATIC_CACHE.get(path)
        if cached and cached[0] == mtime:
            return cached[1], cached[2]
    with open(path, "rb") as handle:
        raw = handle.read()
    ext = os.path.splitext(path)[1].lower()
    gz = gzip.compress(raw, 6) if ext in COMPRESSIBLE and len(raw) >= MIN_GZIP_BYTES else None
    with _STATIC_LOCK:
        _STATIC_CACHE[path] = (mtime, raw, gz)
    return raw, gz


def cors_origins() -> list[str]:
    raw = os.environ.get("CLAUSEGUARD_CORS_ORIGINS", "")
    return [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]


def _read_json(handler) -> dict:
    length = int(handler.headers.get("Content-Length") or 0)
    raw = handler.rfile.read(length) if length else b"{}"
    return json.loads(raw.decode("utf-8") or "{}")


class Handler(BaseHTTPRequestHandler):
    server_version = "ClauseGuard/2.0"
    protocol_version = "HTTP/1.0"   # 关闭长连接，SSE 依靠连接结束自然收尾

    # -- 基础响应 ---------------------------------------------------------- #
    def _security_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Request-Id", self.request_id())

    def request_id(self) -> str:
        if not getattr(self, "_rid", None):
            self._rid = uuid.uuid4().hex[:8]
        return self._rid

    def _cors(self):
        """默认同源；只有显式配置 CLAUSEGUARD_CORS_ORIGINS 时才放行跨域。"""
        origin = (self.headers.get("Origin") or "").rstrip("/")
        allowed = cors_origins()
        if origin and (origin in allowed or "*" in allowed):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")

    def send_json(self, data, status: int = 200, headers: dict | None = None):
        payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self._security_headers()
        self._cors()
        self.end_headers()
        self.wfile.write(payload)

    def send_not_found(self):
        payload = b"404 Not Found"
        self.send_response(404)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self._security_headers()
        self.end_headers()
        self.wfile.write(payload)

    def send_file(self, path: str):
        ext = os.path.splitext(path)[1].lower()
        raw, gz = load_static(path)
        accepts_gzip = "gzip" in (self.headers.get("Accept-Encoding") or "").lower()
        body = gz if (gz is not None and accepts_gzip) else raw
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        if body is gz:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Cache-Control", self._cache_policy(path, ext))
        self._security_headers()
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    @staticmethod
    def _cache_policy(path: str, ext: str) -> str:
        if ext == ".html":
            # 入口必须每次回源校验，否则发版后旧 HTML 会引用已删除的 hash 资源
            return "no-cache"
        if f"{os.sep}assets{os.sep}" in path:
            return "public, max-age=31536000, immutable"
        return "public, max-age=86400"

    def send_bytes(self, payload: bytes, content_type: str, headers: dict | None = None):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self._security_headers()
        self._cors()
        self.end_headers()
        self.wfile.write(payload)

    # -- SSE --------------------------------------------------------------- #
    def start_sse(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("X-Accel-Buffering", "no")
        self.send_header("X-Request-Id", self.request_id())
        self._cors()
        self.end_headers()

    def sse(self, event: str, data) -> None:
        body = json.dumps(data, ensure_ascii=False) if not isinstance(data, str) else data
        self.wfile.write(f"event: {event}\ndata: {body}\n\n".encode("utf-8"))
        self.wfile.flush()

    # -- 路由 -------------------------------------------------------------- #
    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            return self.send_json({
                "ok": True, "engine": "llm" if llm.available() else "rule",
                "vision": llm.vision_available(),
                "model": llm.config()["model"] if llm.available() else None,
            })
        if path == "/api/samples":
            files = sorted(f[:-4] for f in os.listdir(os.path.join(DATA, "contracts")) if f.endswith(".txt"))
            return self.send_json([{"id": f, "name": SAMPLE_NAMES.get(f, f)} for f in files])
        if path == "/api/sample":
            name = os.path.basename((parse_qs(parsed.query).get("name") or [""])[0])
            file_path = os.path.join(DATA, "contracts", f"{name}.txt")
            if not name or not os.path.isfile(file_path):
                return self.send_json({"error": "示例不存在"}, 404)
            with open(file_path, encoding="utf-8") as f:
                return self.send_json({"id": name, "text": f.read()})
        if path == "/api/tools":
            return self.send_json({"protocol": "mcp/1.0", "tools": tools.mcp_tools()})

        return self.serve_static(path)

    def serve_static(self, path: str):
        if path.startswith("/api/"):
            return self.send_json({"error": "接口不存在"}, 404)
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        for root in (DIST, STATIC):
            candidate = os.path.abspath(os.path.join(root, rel))
            if candidate.startswith(root) and os.path.isfile(candidate):
                return self.send_file(candidate)
        # 带扩展名的是静态资源，缺失就返回 404，避免把 HTML 当成 JS 回给浏览器
        if os.path.splitext(rel)[1]:
            return self.send_not_found()
        # 无扩展名的路径按 SPA 路由处理
        index = os.path.join(DIST, "index.html")
        if os.path.isfile(index):
            return self.send_file(index)
        return self.send_json({"error": "not found", "hint": "请先在 web/ 下执行 npm run build"}, 404)

    def do_POST(self):
        path = urlparse(self.path).path
        if rate_limited(self):
            return self.send_json(
                {"error": "请求过于频繁，请稍后再试", "code": "rate_limited"},
                429,
                {"Retry-After": str(int(RATE_WINDOW_SECONDS))},
            )
        try:
            body = _read_json(self)
        except (json.JSONDecodeError, UnicodeDecodeError):
            return self.send_json({"error": "请求体不是合法 JSON"}, 400)

        try:
            if path == "/api/review":
                text = (body.get("text") or "").strip()
                if len(text) < 20:
                    return self.send_json({"error": "合同内容太短，无法审查"}, 400)
                return self.send_json(engine.review(text, allow_ai=body.get("allow_ai") is True))

            if path == "/api/review/stream":
                return self.review_stream(body)

            if path == "/api/letter/stream":
                return self.letter_stream(body)

            if path == "/api/vision_extract":
                return self.vision_extract(body)

            if path == "/api/mcp":
                return self.send_json(self.mcp_jsonrpc(body))

            if path.startswith("/api/tools/"):
                name = path.rsplit("/", 1)[-1]
                if name not in tools.TOOL_SPECS:
                    return self.send_json({"error": f"未知工具：{name}"}, 404)
                res = tools.resolve(name, body.get("args") or body)
                return self.send_json(res["data"] if res["ok"] else {"error": res["error"]},
                                     200 if res["ok"] else 400)

            if path == "/api/revise":
                try:
                    result = revise.revise(
                        clause_text=body.get("text") or "",
                        scenario=body.get("scenario") or "",
                        advice=body.get("advice") or "",
                        category_name=body.get("category_name") or "",
                        nocache=body.get("nocache") is True,
                    )
                except ValueError as exc:
                    return self.send_json({"error": str(exc), "code": "invalid_revision"}, 422)
                except RuntimeError as exc:
                    message = str(exc)
                    if "未配置模型" in message:
                        return self.send_json({"error": "当前未配置模型 Key，无法使用 AI 改写", "code": "llm_unavailable"}, 503)
                    return self.send_json({"error": "模型服务暂不可用，请稍后重试", "code": "llm_error"}, 502)
                return self.send_json(result)

            if path == "/api/export/pdf":
                text = (body.get("text") or "").strip()
                if len(text) < 20:
                    return self.send_json({"error": "合同内容太短，无法导出"}, 400)
                if len(text) > 20000:
                    return self.send_json({"error": "合同超过 20,000 字，请分段导出", "code": "text_too_long"}, 413)
                if not pdf_export.available():
                    return self.send_json({"error": "服务端未安装 PDF 组件，请使用浏览器打印", "code": "pdf_unavailable"}, 501)
                try:
                    payload = pdf_export.build_pdf(text, body.get("title") or None, notes=body.get("notes") or None)
                except Exception:
                    return self.send_json({"error": "PDF 生成失败，请改用浏览器打印", "code": "pdf_failed"}, 502)
                filename = quote(f"{body.get('title') or '合同'}.pdf")
                return self.send_bytes(
                    payload,
                    "application/pdf",
                    {"Content-Disposition": f"attachment; filename=\"contract.pdf\"; filename*=UTF-8''{filename}"},
                )

            if path == "/api/client_error":
                message = str(body.get("message") or "").strip()[:300]
                if not message:
                    return self.send_json({"error": "message required"}, 400)
                context = str(body.get("context") or "")[:120]
                location = str(body.get("url") or "")[:160]
                print(f"[clauseguard][client-error] {guards.redact(context)} | {guards.redact(message)} | {location}")
                return self.send_json({"ok": True})

            return self.send_json({"error": "not found"}, 404)
        except engine.ReviewLimitError as exc:
            return self.send_json({"error": str(exc), "code": exc.code,
                                   "actual": exc.actual, "limit": exc.limit}, 413)
        except Exception as exc:  # 对外兜底：永不 500 空响应
            return self.send_json({"error": f"{type(exc).__name__}: {exc}"}, 500)

    # -- 业务 -------------------------------------------------------------- #
    def review_stream(self, body: dict):
        text = (body.get("text") or "").strip()
        if len(text) < 20:
            return self.send_json({"error": "合同内容太短，无法审查"}, 400)
        started = False

        def emit(event: str, data):
            nonlocal started
            if not started:
                self.start_sse()
                started = True
            self.sse(event, data)

        try:
            engine.review(text, emit=emit, allow_ai=body.get("allow_ai") is True)
            self.sse("done", {"ok": True})
        except Exception as exc:
            if not started:
                raise
            self.sse("error", {"message": f"{type(exc).__name__}: {exc}"})

    def letter_stream(self, body: dict):
        self.start_sse()
        try:
            if body.get("allow_ai") is True and body.get("engine_mode") == "llm" and llm.available():
                messages = engine.build_letter_messages(body)
                for piece in llm.stream_chat(messages, temperature=0.5):
                    self.sse("token", {"text": piece})
                mode = "llm"
            else:
                text = engine.build_letter_template(body)
                for i in range(0, len(text), 18):
                    self.sse("token", {"text": text[i:i + 18]})
                mode = "template"
            self.sse("done", {"mode": mode})
        except Exception as exc:
            self.sse("error", {"message": f"{type(exc).__name__}: {exc}"})

    def vision_extract(self, body: dict):
        if not llm.vision_available():
            return self.send_json({"error": "未配置视觉模型 Key（CLAUSEGUARD_VISION_API_KEY）"}, 400)
        image = body.get("image", "")
        if not image.startswith("data:image/"):
            return self.send_json({"error": "需要 data:image/...;base64 格式的图片"}, 400)
        if len(image) > 14 * 1024 * 1024:
            return self.send_json({"error": "图片过大，请压缩后重试（上限 10MB）"}, 400)
        try:
            text = llm.vision_extract(image)
        except Exception as exc:
            # 外部模型故障与参数错误分开返回，前端才能给出可操作的提示
            message = str(exc)
            if "401" in message or "鉴权" in message or "身份验证" in message:
                return self.send_json({"error": "视觉模型鉴权失败（401）：请检查 CLAUSEGUARD_VISION_API_KEY 是否有效或已过期"}, 502)
            if "429" in message:
                return self.send_json({"error": "视觉模型额度不足或请求过于频繁（429），请稍后重试"}, 502)
            if "网络" in message:
                return self.send_json({"error": "无法连接视觉模型服务：请检查网络、代理或 CLAUSEGUARD_VISION_BASE_URL"}, 502)
            return self.send_json({"error": f"视觉模型调用失败：{type(exc).__name__}（{message[:120]}）"}, 502)
        if "NOT_A_CONTRACT" in text:
            return self.send_json({"error": "未识别到合同内容，请上传清晰的合同照片"}, 400)
        return self.send_json({"text": text, "chars": len(text)})

    def mcp_jsonrpc(self, body: dict) -> dict:
        """最小可用的 MCP 服务端：initialize / tools/list / tools/call。"""
        method = body.get("method")
        rid = body.get("id")
        params = body.get("params") or {}

        def result(payload):
            return {"jsonrpc": "2.0", "id": rid, "result": payload}

        def error(code, message):
            return {"jsonrpc": "2.0", "id": rid, "error": {"code": code, "message": message}}

        if method == "initialize":
            return result({
                "protocolVersion": "2024-11-05",
                "serverInfo": {"name": "clauseguard", "version": "2.0.0"},
                "capabilities": {"tools": {}},
            })
        if method == "tools/list":
            return result({"tools": tools.mcp_tools()})
        if method == "tools/call":
            res = tools.resolve(params.get("name", ""), params.get("arguments") or {})
            if not res["ok"]:
                return result({"isError": True, "content": [{"type": "text", "text": res["error"]}]})
            return result({"isError": False, "content": [
                {"type": "text", "text": json.dumps(res["data"], ensure_ascii=False)}]})
        return error(-32601, f"Method not found: {method}")

    def log_message(self, fmt, *args):
        line = guards.redact(fmt % args)
        if "/api/" in line:
            print(f"[clauseguard][{self.request_id()}] {line}")


def main() -> None:
    here = os.path.dirname(os.path.abspath(__file__))
    llm.load_dotenv(os.path.join(here, "..", ".env"))
    llm.load_dotenv(os.path.join(here, ".env"))
    port = int(os.environ.get("PORT", "8000"))
    host = os.environ.get("HOST", "127.0.0.1")
    state = "LLM 已接入" if llm.available() else "规则引擎模式（未配置 Key）"
    print(f"契约哨兵 ClauseGuard 已启动: http://localhost:{port}  ·  {state}")
    if not os.path.isdir(DIST):
        print("提示：未找到 web/dist，前端请先 `npm --prefix web run build`，或使用 `npm run dev` 开发模式")
    ThreadingHTTPServer((host, port), Handler).serve_forever()


if __name__ == "__main__":
    main()
