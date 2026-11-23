<#
.SYNOPSIS
    GoRentls Digital Twin - MiroFish Launcher & Status Checker
#>

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host " GoRentls Digital Twin & Policy Sandbox (MiroFish)" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan

$MiroFishPath = "C:\Users\sunil\Downloads\MiroFish"
$SeedFile = "C:\Users\sunil\Downloads\gorentls\gorentls_marketplace_seed.md"

# 1. Check if MiroFish directory exists
if (-not (Test-Path $MiroFishPath)) {
    Write-Host "[ERROR] MiroFish directory not found at $MiroFishPath" -ForegroundColor Red
    exit 1
}

# 2. Check if MiroFish backend is responding
try {
    $response = Invoke-RestMethod -Uri "http://127.0.0.1:5001/api/graph/project/list" -Method Get -TimeoutSec 3 -ErrorAction Stop
    Write-Host "[OK] MiroFish Backend is LIVE at http://127.0.0.1:5001" -ForegroundColor Green
} catch {
    Write-Host "[INFO] MiroFish Backend is not currently running." -ForegroundColor Yellow
    Write-Host "       Start it by opening a terminal and running:" -ForegroundColor Yellow
    Write-Host "       cd $MiroFishPath; npm run dev" -ForegroundColor White
}

# 3. Verify Seed Document
if (Test-Path $SeedFile) {
    Write-Host "[OK] GoRentls Seed Document is ready at:" -ForegroundColor Green
    Write-Host "     $SeedFile" -ForegroundColor White
} else {
    Write-Host "[WARN] Seed document missing." -ForegroundColor Yellow
}

Write-Host "`nTo run the GoRentls market simulation:" -ForegroundColor Cyan
Write-Host "1. In MiroFish UI (http://localhost:3000), click 'Upload Seed Material'"
Write-Host "2. Select: $SeedFile"
Write-Host "3. Input your policy question (e.g. commission increase or deposit rules)"
Write-Host "4. Click 'Start Simulation' and view the ReportAgent predictions."
