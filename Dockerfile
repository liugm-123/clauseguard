# ---------- 阶段 1：构建前端 ----------
FROM node:20-alpine AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json* ./
RUN npm ci || npm install
COPY web/ ./
RUN npm run build

# ---------- 阶段 2：运行后端（标准库 + 可选 PDF 依赖） ----------
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PORT=8000 \
    HOST=0.0.0.0

# 服务端 PDF 导出：中文字体 + reportlab（缺失时接口自动回退浏览器打印）
RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-wqy-zenhei \
    && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir reportlab==4.2.5

COPY server/ ./server/
COPY --from=web /app/web/dist ./web/dist
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD python -c "import os,urllib.request;urllib.request.urlopen('http://127.0.0.1:%s/api/health' % os.environ.get('PORT','8000'))" || exit 1
CMD ["python", "server/app.py"]
