# scripts/run-sonar-analysis.ps1
# Script to run SonarQube analysis for GORENTALS (Java backend) and gorentals-frontend (Next.js frontend)

$SonarUrl = "http://localhost:9000"

Write-Host "=========================================" -ForegroundColor Cyan
Write-Host " Starting SonarQube Code Quality Analysis" -ForegroundColor Cyan
Write-Host " SonarQube Server URL: $SonarUrl" -ForegroundColor Cyan
Write-Host "=========================================" -ForegroundColor Cyan

# 1. Backend Analysis (Java Spring Boot)
Write-Host "`n[1/2] Analyzing Backend (GORENTALS)..." -ForegroundColor Yellow
Push-Location GORENTALS

Write-Host "Compiling Java sources..." -ForegroundColor Gray
.\mvnw.cmd clean compile
if ($LASTEXITCODE -ne 0) {
    Write-Error "Java compilation failed. Cannot proceed with backend scan."
    Pop-Location
    exit $LASTEXITCODE
}

Write-Host "Running Maven SonarQube Scanner..." -ForegroundColor Gray
.\mvnw.cmd org.sonarsource.scanner.maven:sonar-maven-plugin:4.0.0.4121:sonar -Dsonar.host.url=$SonarUrl
if ($LASTEXITCODE -ne 0) {
    Write-Warning "Backend SonarQube scan failed. Ensure SonarQube is running at $SonarUrl."
} else {
    Write-Host "Backend scan completed successfully." -ForegroundColor Green
}
Pop-Location

# 2. Frontend Analysis (Next.js TypeScript)
Write-Host "`n[2/2] Analyzing Frontend (gorentals-frontend)..." -ForegroundColor Yellow
Push-Location gorentals-frontend

Write-Host "Running Node SonarQube Scanner..." -ForegroundColor Gray
npx @sonar/scan -Dsonar.host.url=$SonarUrl
if ($LASTEXITCODE -ne 0) {
    Write-Warning "Frontend SonarQube scan failed. Ensure SonarQube is running at $SonarUrl."
} else {
    Write-Host "Frontend scan completed successfully." -ForegroundColor Green
}
Pop-Location

Write-Host "`n=========================================" -ForegroundColor Cyan
Write-Host " SonarQube Analysis Pipeline Completed!" -ForegroundColor Cyan
Write-Host "=========================================" -ForegroundColor Cyan
