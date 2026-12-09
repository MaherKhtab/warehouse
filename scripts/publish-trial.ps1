# نشر نسخة التجربة للعملاء من هذا الجهاز عبر Cloudflare Tunnel (بلا حساب ولا تكلفة).
# - الموقع يعمل بوضع الإنتاج على المنفذ 3200 بقاعدة بيانات مستقلة (.data/pglite-live) لا تختلط ببيانات التطوير.
# - الرابط العام يُكتب في «رابط_التجربة.txt» ويظهر على الشاشة. يبقى يعمل ما دام هذا الجهاز مشغّلاً وهذه النافذة مفتوحة.
# - الرابط المجاني (trycloudflare.com) يتغير في كل تشغيل؛ للنطاق الخاص الدائم راجع README.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Cloudflared = Join-Path (Split-Path -Parent $Root) "tools\cloudflared.exe"
$Port = 3200
$Log = Join-Path $env:TEMP "warehouse-tunnel.log"

if (-not (Test-Path $Cloudflared)) { throw "cloudflared.exe غير موجود في $Cloudflared" }
Set-Location $Root

Write-Host "1) فتح النفق..." -ForegroundColor Cyan
if (Test-Path $Log) { Remove-Item $Log -Force }
$tunnel = Start-Process -FilePath $Cloudflared -ArgumentList "tunnel", "--no-autoupdate", "--url", "http://localhost:$Port" -RedirectStandardError $Log -PassThru -WindowStyle Hidden
$url = $null
for ($i = 0; $i -lt 60 -and -not $url; $i++) {
  Start-Sleep -Seconds 1
  if (Test-Path $Log) { $m = Select-String -Path $Log -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" | Select-Object -First 1; if ($m) { $url = $m.Matches[0].Value } }
}
if (-not $url) { Stop-Process -Id $tunnel.Id -Force; throw "تعذر الحصول على رابط النفق (راجع $Log)" }
Write-Host "   الرابط: $url" -ForegroundColor Green

$env:APP_URL = $url
$env:BETTER_AUTH_URL = $url
$env:BETTER_AUTH_TRUSTED_ORIGINS = "$url,http://localhost:$Port"
$env:LOCAL_DATABASE = "1"
$env:LOCAL_DATABASE_DIR = "pglite-live"

Write-Host "2) بناء نسخة الإنتاج بالرابط الجديد (دقيقة أو دقيقتان)..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { Stop-Process -Id $tunnel.Id -Force; throw "فشل البناء" }

$out = Join-Path (Split-Path -Parent $Root) "رابط_التجربة.txt"
Set-Content -Path $out -Value $url -Encoding utf8
Write-Host ""
Write-Host "==========================================" -ForegroundColor Green
Write-Host " رابط التجربة للعملاء: $url" -ForegroundColor Green
Write-Host " (محفوظ في $out)" -ForegroundColor Green
Write-Host " أبقِ هذه النافذة مفتوحة. للإيقاف: Ctrl+C" -ForegroundColor Yellow
Write-Host "==========================================" -ForegroundColor Green

try {
  npx next start -p $Port
} finally {
  Stop-Process -Id $tunnel.Id -Force -ErrorAction SilentlyContinue
}
