# CloudBase 接入与部署记录

> 接入日期：2026-12-20。环境与云托管服务都已在腾讯云 CloudBase（国内站）创建并可用。

## 当前状态

| 项 | 值 |
| --- | --- |
| 站点 | 国内站（`cloud.tencent.com`） |
| 地域 | `ap-shanghai` |
| 环境 ID | `clauseguard-d3gmyjs3r40de63d4`（个人版，到期 2027-01-20） |
| 云托管服务 | `clauseguard`（容器型，源码构建） |
| 规格 | 0.25 核 / 0.5 GB，最小实例 1，最大实例 5，端口 8000 |
| 默认访问地址 | <https://clauseguard-369206-11-1526032380.sh.run.tcloudbase.com> |
| 审查引擎 | 规则模式（云托管环境变量未配置模型 Key，`engine=rule`） |

## 本机接入方式（CLI + MCP）

1. **CloudBase CLI**：`@cloudbase/cli@3.10.1` 安装在
   `D:\AI\Trae\_tools\cloudbase-cli`，用工作区内置 Node 20 运行
   （该机器 `node` 不在系统 PATH）。
2. **登录**：`tcb login --flow web` 完成账号级授权；CLI 的 HOME 被重定向到
   `D:\AI\Trae\_tools\cloudbase-home`（Node 无法写用户目录 `.config`），
   凭证只保存在该目录的 `.config\.cloudbase\auth.json`，**不在仓库里**。
   运行 CLI 时需设置 `USERPROFILE`/`HOME` 为该目录并清空失效的代理变量。
3. **绑定环境**：`tcb env use clauseguard-d3gmyjs3r40de63d4`。
4. **MCP Server**：`@cloudbase/cloudbase-mcp@2.39.1` 同目录安装，通过 stdio 启动。
5. **Harness 接入**：配置型 bundle `@local/cloudbase-mcp`
   （源码 `D:\AI\Trae\_tools\dsh-cloudbase-bundle`，已用 `plugin_manager install_bundle` 安装）。
   它往当前 desktop profile 插入一个 `@deepseek-ai/dsh-mcp-client` 条目：

   ```yaml
   serverName: cloudbase
   transport: stdio
   command: D:\AI\Trae\temp_20261028_01\node20\node-v20.19.0-win-x64\node.exe
   args: [D:\AI\Trae\_tools\cloudbase-cli\node_modules\@cloudbase\cloudbase-mcp\dist\cli.cjs]
   cwd: D:\AI\Trae\clauseguard
   env: { USERPROFILE: D:\AI\Trae\_tools\cloudbase-home, HOME: same, TCB_SITE: domestic, TCB_REGION: ap-shanghai, proxies: '' }
   ```

   接入后在会话里出现 40 个 `mcp__cloudbase__*` 工具（`auth`、`queryCloudRun`、
   `manageCloudRun`、`queryLogs`、`searchKnowledgeBase` 等）。
   首次调用 `auth(action="status")` 返回 `auth_status: READY`、
   `current_env_id: clauseguard-d3gmyjs3r40de63d4`。

> 说明：官方 skill 的首选是 `npx plugins add TencentCloudBase/cloudbase-plugin`，
> 但该命令只认 Claude Code / Cursor / Codex 等目标，不认 DeepSeek Harness；
> 这里改用官方同样的 stdio MCP Server，并以 Harness 原生 bundle 形式接入，效果相同。

## 线上验证（2026-12-20）

- `GET /api/health` → `200 {"ok": true, "engine": "rule", "vision": false, "model": null}`
- 无头 Edge 打开默认域名：直接进入首页（本次未出现中间页），登录 `contract2026` 成功；
- 点击「完整示例」→ 报告「发现 8 处需关注的条款」（10 条已检查，高风险 4）；
- 合同修订：第三条「一键替换此条」生效；「下载正式合同 PDF」下载得到合法 `%PDF`（约 54 KB）；
- 纸质批注页正常渲染（1.05 倍缩放）；控制台 0 报错。

## 后续重新部署

改完代码并推送到 GitHub 后，任选其一：

- **MCP**（新会话自动可用）：调用 `manageCloudRun(action="deploy", serverName="clauseguard", targetPath="D:\\AI\\Trae\\clauseguard", serverConfig={...})`，再轮询构建/运行日志；
- **CLI**（在 `D:\AI\Trae\_tools\cloudbase-cli` 下，先按上面设置 `USERPROFILE`、`HOME` 并清代理）：

  ```
  node node_modules\@cloudbase\cli\bin\tcb cloudrun deploy --service-name clauseguard --source D:\AI\Trae\clauseguard --min-num 1 --max-num 5 --wait
  ```

- 或直接在云托管控制台的 `clauseguard` 服务里触发新版本部署。

## 注意事项

- **默认域名**：腾讯云文档定位为开发测试，可能存在访问提示中间页与频率风控；长期正式使用应绑定已完成 ICP 备案的自定义域名（备案通常 1~3 周）。
- **60 秒请求上限**：云托管单请求限时 60s。规则审查很快；单条 AI 改写通常 3~10s；整份合同的 LLM 流式审查在长合同上可能被截断。
- **环境到期**：2027-01-20，记得续费。
- **公开安全**：登录仍是前端门禁，接口无服务端鉴权；当前未配置模型 Key，不产生 AI 费用。不要直接往这个公开环境塞高余额 Key。
