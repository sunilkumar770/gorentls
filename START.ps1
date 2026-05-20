# GoRentals One-Click Dev Launcher
# Run from repo root: .\START.ps1
# Requires: Java 21, Maven, Node 18+

# Load GORENTALS/.env file first if it exists
$envPath = Join-Path $PSScriptRoot "GORENTALS\.env"
if (Test-Path $envPath) {
    Get-Content $envPath | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith('#')) {
            $parts = $line -split '=', 2
            if ($parts.Length -eq 2) {
                $key   = $parts[0].Trim()
                $value = $parts[1].Trim()
                # Remove quotes if present
                $value = $value -replace "^['""]|['""]$" , ""
                [System.Environment]::SetEnvironmentVariable($key, $value, 'Process')
            }
        }
    }
}

if (-not $env:JWT_SECRET) {
    # Generate a fallback long JWT_SECRET for local dev
    $bytes = New-Object byte[] 48
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    $env:JWT_SECRET = [System.Convert]::ToBase64String($bytes)
}

Write-Host 'Starting GoRentals...' -ForegroundColor Cyan

# Automated port cleanup
$ports = @(8080, 3000)
foreach ($port in $ports) {
    $procId = (Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue).OwningProcess
    if ($procId) {
        Write-Host "  Port $port in use by PID $procId. Clearing..." -ForegroundColor Yellow
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    }
}

# Starting backend on :8080...
$backendJob = Start-Job -ScriptBlock {
    $env:JWT_SECRET = $args[0]
    Set-Location $using:PSScriptRoot\GORENTALS
    if (Test-Path .env) {
        Get-Content .env | ForEach-Object {
            if ($_ -match '^([^#=]+)=(.*)$') {
                $name = $matches[1].Trim()
                $value = $matches[2].Trim()
                Set-Item "Env:$name" $value
            }
        }
    }
    Set-Item "Env:SPRING_PROFILES_ACTIVE" "dev"
    .\mvnw.cmd spring-boot:run -q
} -ArgumentList $env:JWT_SECRET

Start-Sleep -Seconds 3

Write-Host 'Starting frontend on :3000...' -ForegroundColor Green
$frontendJob = Start-Job -ScriptBlock {
    Set-Location $using:PSScriptRoot\gorentals-frontend
    npm run dev
}

Write-Host ''
Write-Host '  Backend:   http://localhost:8080' -ForegroundColor Cyan
Write-Host '  Frontend:  http://localhost:3000' -ForegroundColor Cyan
Write-Host '  Press Ctrl+C to stop.' -ForegroundColor DarkGray
Write-Host ''

try {
    while ($true) {
        Receive-Job -Job $backendJob  | ForEach-Object { Write-Host [backend] $_ -ForegroundColor DarkGray }
        Receive-Job -Job $frontendJob | ForEach-Object { Write-Host [frontend] $_ -ForegroundColor DarkCyan }
        if ($backendJob.State  -eq 'Failed') { Write-Host 'Backend crashed.' -ForegroundColor Red; break }
        if ($frontendJob.State -eq 'Failed') { Write-Host 'Frontend crashed.' -ForegroundColor Red; break }
        Start-Sleep -Milliseconds 500
    }
} finally {
    Stop-Job  -Job $backendJob, $frontendJob -ErrorAction SilentlyContinue
    Remove-Job -Job $backendJob, $frontendJob -Force -ErrorAction SilentlyContinue
    Write-Host 'Stopped. Goodbye!' -ForegroundColor Green
}
