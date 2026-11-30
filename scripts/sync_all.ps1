# 旅遊AI 跨裝置一鍵同步腳本（PC / NB / GitHub / Google Drive）
$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

Write-Host "1. 同步產生 data/trips-data.js（供 Chrome 直接開啟 index.html 使用）..." -ForegroundColor Cyan
python -c "from pathlib import Path; j = Path('data/trips.json').read_text(encoding='utf-8'); Path('data/trips-data.js').write_text('window.TRAVEL_AI_DEFAULT_DATA = ' + j + ';\n', encoding='utf-8')"

if (Test-Path ".git") {
    Write-Host "2. 同步 GitHub 儲存庫..." -ForegroundColor Cyan
    git add index.html styles.css app.js data/trips.json data/trips-data.js scripts/ README.md
    $status = git status --porcelain
    if ($status) {
        $ts = Get-Date -Format "yyyy-MM-dd HH:mm"
        git commit -m "更新旅遊AI資料與筆記 ($ts)"
    }
    $remote = git remote
    if ($remote) {
        git pull --rebase
        git push
        Write-Host "GitHub 同步完成！" -ForegroundColor Green
    } else {
        Write-Host "尚未設定 GitHub remote，請參考 README.md 綁定您的 GitHub 倉庫。" -ForegroundColor Yellow
    }
} else {
    Write-Host "尚未初始化 Git 倉庫，請執行 git init 並參考 README.md。" -ForegroundColor Yellow
}
