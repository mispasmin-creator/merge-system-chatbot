<#
  Starts the chatbot on this PC:  bun run local
  Needs: Docker Desktop with the ERP running (merge-system-db), Bun, and a filled-in .env.
  Safe to run every time. Press Ctrl+C to stop the service.

  -SkipSetup  go straight to starting the service (nothing changed since the last run)
#>
param([switch]$SkipSetup, [string]$DbContainer = "merge-system-db")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Stop-WithMessage([string]$text) { Write-Host "`n$text" -ForegroundColor Red; exit 1 }
function Read-EnvValue([string]$file, [string]$name) {
  $line = Get-Content $file | Where-Object { $_ -match "^\s*$name\s*=" } | Select-Object -First 1
  if (-not $line) { return "" }
  return ($line -replace "^\s*$name\s*=\s*", "").Trim().Trim('"').Trim("'")
}
function Invoke-Step([string]$title, [scriptblock]$action) {
  Write-Host "`n== $title" -ForegroundColor Cyan
  # Native tools write progress to stderr; only the exit code decides success.
  $ErrorActionPreference = "Continue"
  $global:LASTEXITCODE = 0
  & $action
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage "Failed: $title" }
}
function Get-DbLogin([string]$name, [string]$user) {
  $m = [regex]::Match((Read-EnvValue ".env" $name), '^postgres(?:ql)?://([^:]+):([^@]+)@[^/]+/([^?]+)')
  if (-not $m.Success -or $m.Groups[1].Value -ne $user) { Stop-WithMessage "$name in .env must be postgresql://${user}:<password>@localhost:5433/<database>" }
  if ($m.Groups[2].Value -notmatch '^[A-Za-z0-9_.-]+$') { Stop-WithMessage "$name in .env: use only letters, numbers, _ . - in the local password." }
  return $m
}

$bunVersion = if (Get-Command bun -ErrorAction SilentlyContinue) { (bun --version) -replace "-.*$", "" } else { "0.0.0" }
if ([version]$bunVersion -lt [version]"1.3.0") {
  # Seen with 1.2.4 on Windows: once the database client is loaded, every Excel report takes 10 seconds.
  Stop-WithMessage "Bun 1.3 or newer is needed (found $bunVersion). Run: npm install -g bun@latest"
}
if (-not (Test-Path ".env")) { Stop-WithMessage ".env is missing. Copy .env.example to .env and fill it in." }
if (-not ($env:OPENAI_API_KEY -or $env:ANTHROPIC_API_KEY -or (Read-EnvValue ".env" "OPENAI_API_KEY") -or (Read-EnvValue ".env" "ANTHROPIC_API_KEY"))) {
  Write-Host "No AI key in .env. That is fine if it is saved in the ERP: Settings > Profile > AI Assistant Key (Super Admin)." -ForegroundColor Yellow
}
$backendEnv = Join-Path $root "..\master-system-backend\.env"
if ((Test-Path $backendEnv) -and (Read-EnvValue $backendEnv "JWT_SECRET") -cne (Read-EnvValue ".env" "JWT_SECRET_BACKEND")) {
  Stop-WithMessage "JWT_SECRET_BACKEND in .env is not the same as JWT_SECRET in master-system-backend\.env. Copy it from there."
}

if (-not $SkipSetup) {
  Invoke-Step "Packages" { bun install }
  Invoke-Step "Redis" { docker compose -f docker-compose.local.yml up -d }
  Invoke-Step "Database logins (read-only ERP login, separate chat database)" {
    $ro = Get-DbLogin "ERP_DATABASE_URL_RO" "chatbot_ro"
    $rw = Get-DbLogin "CHAT_DATABASE_URL" "chatbot_rw"
    $erpDb = $ro.Groups[3].Value
    $sql = @(
      (Get-Content "sql\01-chatbot-ro-role.sql" -Raw),
      "ALTER ROLE chatbot_ro WITH PASSWORD '$($ro.Groups[2].Value)';",
      (Get-Content "sql\02-chatbot-db.sql" -Raw),
      "ALTER ROLE chatbot_rw WITH PASSWORD '$($rw.Groups[2].Value)';"
    ) -join "`n"
    $sql | docker exec -i $DbContainer psql -q -U postgres -d $erpDb -v ON_ERROR_STOP=1
  }
  Invoke-Step "Database clients" { bun run db:generate }
  Invoke-Step "Chat tables" { bun --env-file=.env run db:migrate:chat }
  Invoke-Step "Chat widget" { bun scripts/build-widget.mjs }
}

Write-Host "`n== Chatbot starting on http://localhost:5100 (Ctrl+C to stop)" -ForegroundColor Green
Set-Location (Join-Path $root "packages\service")
bun --env-file=../../.env src/server.ts
