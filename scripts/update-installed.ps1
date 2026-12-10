$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$baseDir = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -LiteralPath (Join-Path $baseDir 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$installer = Join-Path $baseDir "release\Gemini Project Studio Setup $version.exe"
if (!(Test-Path -LiteralPath $installer -PathType Leaf)) {
    throw "Chưa tìm thấy bộ cài $version. Hãy chạy npm run package:win trong thư mục dự án."
}
# Let the installer update the executable, its ASAR integrity data, compiler and extension together.
# NSIS owns installation scope, graceful shutdown prompts and elevation.
Write-Host "Đang mở bộ cài Amee $version..." -ForegroundColor Cyan
& $installer | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Bộ cài dừng với mã $LASTEXITCODE." }
Write-Host "Nếu dùng extension dạng unpacked, bấm Reload tại trang quản lý tiện ích rồi tải lại tab Gemini." -ForegroundColor Green
