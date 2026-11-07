<#
.SYNOPSIS
    一键启动契约哨兵 ClauseGuard（本地测试用）。

.DESCRIPTION
    1. 自动寻找可用的 Python 3.10+（本机 python / py -3 / 常见安装路径）；
    2. 首次运行时从 .env.example 生成 .env；
    3. 端口被占用且服务已经健康时，直接打开浏览器，不重复启动；
    4. 启动后等待 /api/health 就绪，再打开 http://localhost:8000。

.EXAMPLE
    .\scripts\start.ps1

.EXAMPLE
    .\scripts\start.ps1 -Port 8080 -NoBrowser
#>
[CmdletBinding()]
param(
    [int]$Port = 8000,
    [switch]$NoBrowser
)

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$base = "http://127.0.0.1:$Port"

function Test-Health {
    try {
        $r = Invoke-WebRequest "$base/api/health" -UseBasicParsing -TimeoutSec 2
        return $r.StatusCode -eq 200
    }
    catch { return $false }
}

function Find-Python {
    $candidates = @()
    if ($env:CLAUSEGUARD_PYTHON) { $candidates += @{ Exe = $env:CLAUSEGUARD_PYTHON; Args = @() } }
    $candidates += @(
        @{ Exe = 'python'; Args = @() }
        @{ Exe = 'py'; Args = @('-3') }
        @{ Exe = "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe"; Args = @() }
        @{ Exe = "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe"; Args = @() }
        @{ Exe = 'D:\anaconda\python.exe'; Args = @() }
        @{ Exe = 'C:\Python312\python.exe'; Args = @() }
    )
    foreach ($c in $candidates) {
        if ($c.Exe -match '[\\/]' -and -not (Test-Path -LiteralPath $c.Exe)) { continue }
        try {
            $out = & $c.Exe @($c.Args) -c "import sys;print('%d.%d' % sys.version_info[:2])" 2>$null
            if ($LASTEXITCODE -eq 0 -and "$out" -match '^\d+\.\d+$' -and [version]"$out" -ge [version]'3.10') {
                return [pscustomobject]@{ Exe = $c.Exe; Args = $c.Args; Version = "$out" }
            }
        }
        catch { }
    }
    return $null
}

Write-Host ''
Write-Host '  契约哨兵 ClauseGuard · 本地启动' -ForegroundColor Cyan
Write-Host '  ------------------------------------' -ForegroundColor DarkGray

# 0. 已经在跑就直接打开
if (Test-Health) {
    Write-Host "  服务已在运行：$base" -ForegroundColor Green
    if (-not $NoBrowser) { Start-Process $base }
    return
}

# 1. Python
$py = Find-Python
if (-not $py) {
    Write-Host '  没有找到 Python 3.10+。' -ForegroundColor Red
    Write-Host '  请安装 Python（https://www.python.org/downloads/），安装时勾选 Add to PATH。' -ForegroundColor Yellow
    Write-Host '  已安装但不在 PATH，可先指定：$env:CLAUSEGUARD_PYTHON="D:\...\python.exe"' -ForegroundColor Yellow
    return
}
Write-Host "  Python：$($py.Exe) $($py.Version)" -ForegroundColor DarkGray

# 2. 环境变量
if (-not (Test-Path '.env')) {
    Copy-Item '.env.example' '.env'
    Write-Host '  已从 .env.example 生成 .env（未填 Key 时自动运行规则引擎模式）' -ForegroundColor Yellow
}

# 3. 启动
$env:PORT = "$Port"
$env:PYTHONIOENCODING = 'utf-8'
$argList = @()
$argList += $py.Args
$argList += 'server/app.py'
Write-Host "  正在启动：$($py.Exe) $($argList -join ' ')" -ForegroundColor DarkGray
Start-Process -FilePath $py.Exe -ArgumentList $argList -WorkingDirectory $root -WindowStyle Minimized

# 4. 等待就绪
$ok = $false
for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 400
    if (Test-Health) { $ok = $true; break }
}
if (-not $ok) {
    Write-Host '  启动超时。请查看新打开的最小化窗口里的报错信息。' -ForegroundColor Red
    return
}

# 5. 报告模式并打开浏览器
try {
    $h = Invoke-RestMethod "$base/api/health" -TimeoutSec 3
    $mode = if ($h.engine -eq 'llm') { "大模型模式（$($h.model)）" } else { '规则引擎模式（未配置 Key）' }
    Write-Host "  就绪：$base" -ForegroundColor Green
    Write-Host "  引擎：$mode" -ForegroundColor Green
    Write-Host "  视觉：$(if ($h.vision) { '已配置' } else { '未配置（拍照上传不可用）' })" -ForegroundColor DarkGray
}
catch { Write-Host "  就绪：$base" -ForegroundColor Green }

if (-not $NoBrowser) { Start-Process $base }
Write-Host ''
