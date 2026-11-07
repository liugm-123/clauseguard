<#
.SYNOPSIS
    契约哨兵自检：在答辩或演示前，用一条命令确认环境、Key、模型与接口是否可用。

.DESCRIPTION
    检查项：
      1. Python 3.10+ 是否可用
      2. .env 是否存在、两个 Key 是否填写（只显示掩码）
      3. 服务是否运行、当前引擎模式
      4. 完整审查链路（小合同，消耗少量 token）
      5. 协商函流式链路
    加 -Vision 额外测试拍照转录（会产生一次视觉模型调用费用）。

.EXAMPLE
    .\scripts\diagnose.ps1

.EXAMPLE
    .\scripts\diagnose.ps1 -Vision -Port 8000
#>
[CmdletBinding()]
param(
    [int]$Port = 8000,
    [switch]$Vision
)

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$base = "http://127.0.0.1:$Port"
$rows = @()

function Add-Row($item, $status, $detail) {
    $color = switch ($status) { 'OK' { 'Green' } 'WARN' { 'Yellow' } 'FAIL' { 'Red' } default { 'Gray' } }
    $script:rows += [pscustomobject]@{ 检查项 = $item; 结果 = $status; 说明 = $detail }
    Write-Host ("  [{0,-4}] {1,-22} {2}" -f $status, $item, $detail) -ForegroundColor $color
}

Write-Host ''
Write-Host '  契约哨兵 ClauseGuard · 自检' -ForegroundColor Cyan
Write-Host '  ================================' -ForegroundColor DarkGray

# ---- 1. Python ----
$pyOk = $false
foreach ($exe in @('python', 'py', 'D:\anaconda\python.exe')) {
    try {
        $v = & $exe -c "import sys;print('%d.%d'%sys.version_info[:2])" 2>$null
        if ($LASTEXITCODE -eq 0 -and "$v" -match '^\d+\.\d+$') {
            $pyOk = [version]"$v" -ge [version]'3.10'
            Add-Row 'Python' $(if ($pyOk) { 'OK' } else { 'FAIL' }) "$exe → $v"
            break
        }
    }
    catch { }
}
if (-not $pyOk) { Add-Row 'Python' 'FAIL' '未找到 3.10+，无法运行 server/app.py' }

# ---- 2. 环境变量 ----
if (Test-Path '.env') {
    $envText = Get-Content '.env' -Raw
    Add-Row '.env' 'OK' '文件存在'
    foreach ($pair in @(@('主模型', 'CLAUSEGUARD_API_KEY'), @('视觉模型', 'CLAUSEGUARD_VISION_API_KEY'))) {
        $label, $key = $pair
        if ($envText -match "(?m)^$key\s*=\s*(\S+)") {
            $val = $Matches[1]
            $mask = $val.Substring(0, [Math]::Min(6, $val.Length)) + '****' + $val.Substring([Math]::Max(0, $val.Length - 4))
            Add-Row "$label Key" 'OK' $mask
        }
        else {
            Add-Row "$label Key" 'WARN' '未填写（相关功能会降级）'
        }
    }
}
else {
    Add-Row '.env' 'WARN' '不存在，将只运行规则引擎；执行 copy .env.example .env'
}

# ---- 3. 服务 ----
$health = $null
try {
    $health = Invoke-RestMethod "$base/api/health" -TimeoutSec 3
    Add-Row '服务' 'OK' "$base（引擎：$($health.engine)）"
}
catch {
    Add-Row '服务' 'FAIL' "未运行，先执行 .\scripts\start.ps1"
}

if ($health) {
    # ---- 4. 审查链路 ----
    $sample = '第三条 租金及押金：月租金 2000 元，押金 6000 元，退房时甲方视房屋状况决定是否退还。第四条 违约责任：乙方提前退租应支付相当于 6 个月租金的违约金，已付租金不予退还。'
    $body = @{ text = $sample } | ConvertTo-Json -Compress
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try {
        $res = Invoke-RestMethod "$base/api/review" -Method Post -Body ([Text.Encoding]::UTF8.GetBytes($body)) -ContentType 'application/json' -TimeoutSec 180
        $sw.Stop()
        $detail = "$($res.findings.Count) 条风险 / $($res.engine_mode) / $([int]$sw.Elapsed.TotalSeconds)s / 风险值 $($res.risk_score)"
        Add-Row '审查链路' $(if ($res.findings.Count -gt 0) { 'OK' } else { 'WARN' }) $detail
    }
    catch {
        $sw.Stop()
        Add-Row '审查链路' 'FAIL' $_.Exception.Message
    }

    # ---- 5. 协商函流式 ----
    try {
        $payload = @{
            category_name = '房屋租赁合同'
            findings      = @(@{
                    clause_title    = '第三条 租金及押金'
                    advice          = '押金金额过高且退还条件不明'
                    risk_level_name = '高风险'
                    citations       = @(@{ law_name = '《民法典》'; article = '第七百一十条' })
                })
        } | ConvertTo-Json -Depth 6 -Compress
        $resp = Invoke-WebRequest "$base/api/letter/stream" -Method Post -Body ([Text.Encoding]::UTF8.GetBytes($payload)) -ContentType 'application/json' -UseBasicParsing -TimeoutSec 120
        $raw = [Text.Encoding]::UTF8.GetString($resp.RawContentStream.ToArray())
        $tokens = ([regex]::Matches($raw, 'event: token')).Count
        $mode = if ($raw -match '"mode":\s*"llm"') { 'LLM' } else { '模板' }
        Add-Row '协商函流式' $(if ($tokens -gt 0) { 'OK' } else { 'FAIL' }) "$tokens 个 token 帧（$mode）"
    }
    catch {
        Add-Row '协商函流式' 'FAIL' $_.Exception.Message
    }

    # ---- 6. 视觉（可选） ----
    if ($Vision) {
        $photo = 'server/data/test_contract_photo.jpg'
        if (-not (Test-Path $photo)) {
            Add-Row '拍照转录' 'WARN' "缺少测试图 $photo"
        }
        else {
            try {
                $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($photo))
                $vbody = @{ image = "data:image/jpeg;base64,$b64" } | ConvertTo-Json -Compress
                $vr = Invoke-RestMethod "$base/api/vision_extract" -Method Post -Body ([Text.Encoding]::UTF8.GetBytes($vbody)) -ContentType 'application/json' -TimeoutSec 180
                Add-Row '拍照转录' 'OK' "$($vr.chars) 字"
            }
            catch {
                $msg = $_.ErrorDetails.Message
                if (-not $msg) { $msg = $_.Exception.Message }
                try { $msg = ($msg | ConvertFrom-Json).error } catch { }
                if (-not $msg) { $msg = '未知错误' }
                Add-Row '拍照转录' 'FAIL' $msg
            }
        }
    }
}

Write-Host '  ================================' -ForegroundColor DarkGray
$failCount = @($rows | Where-Object { $_.结果 -eq 'FAIL' }).Count
if ($failCount -eq 0) {
    Write-Host '  结论：可以演示。' -ForegroundColor Green
}
else {
    Write-Host ("  结论：有 {0} 项失败，请按上面的说明修复后再演示。" -f $failCount) -ForegroundColor Red
}
Write-Host ''
