<#
  One-shot local database setup for the chatbot (Windows / PowerShell).

  What it does, in order:
    1. Runs sql/01-chatbot-ro-role.sql against the ERP database (read-only role chatbot_ro)
    2. Runs sql/02-chatbot-db.sql against the ERP database (role chatbot_rw + the separate `chatbot` database)
    3. Sets both role passwords to the ones in your .env connection strings
    4. Verifies both logins work and that chatbot_ro cannot write

  Why a script: the SQL files use psql-only commands (\gexec, \connect) so they do NOT run in
  Azure Data Studio or pgAdmin's query tool, and they deliberately do not contain passwords.

  Prerequisite: the ERP database (default name `passary`) already exists and has the ERP tables
  restored into it, because chatbot_ro is granted SELECT on the tables that exist when 01 runs.

  Usage (from the repo root):
    powershell -ExecutionPolicy Bypass -File scripts\setup-local-db.ps1
    powershell -ExecutionPolicy Bypass -File scripts\setup-local-db.ps1 -PgBin "C:\Program Files\PostgreSQL\17\bin"
#>
param(
  [string]$PgBin = "",
  [string]$AdminUser = "postgres",
  [string]$EnvFile = "",
  [System.Security.SecureString]$AdminPassword = $null
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if (-not $EnvFile) { $EnvFile = Join-Path $root ".env" }

# --- locate psql ---------------------------------------------------------------------------
if (-not $PgBin) {
  $candidates = Get-ChildItem "C:\Program Files\PostgreSQL" -Directory -ErrorAction SilentlyContinue |
    Sort-Object { [int]($_.Name -replace '\D', '0') } -Descending
  foreach ($c in $candidates) {
    if (Test-Path (Join-Path $c.FullName "bin\psql.exe")) { $PgBin = Join-Path $c.FullName "bin"; break }
  }
}
$psql = Join-Path $PgBin "psql.exe"
if (-not (Test-Path $psql)) { throw "psql.exe not found. Pass -PgBin 'C:\Program Files\PostgreSQL\<version>\bin'." }

# --- read connection strings from .env -------------------------------------------------------
if (-not (Test-Path $EnvFile)) { throw ".env not found at $EnvFile" }
function Get-EnvValue([string]$name) {
  $line = Get-Content $EnvFile | Where-Object { $_ -match "^\s*$name\s*=" } | Select-Object -First 1
  if (-not $line) { throw "$name is missing from $EnvFile" }
  return ($line -replace "^\s*$name\s*=\s*", "").Trim().Trim('"').Trim("'")
}
function Parse-PgUrl([string]$url) {
  $u = [System.Uri]($url -replace '^postgres(ql)?://', 'http://')
  $userInfo = $u.UserInfo.Split(':', 2)
  [pscustomobject]@{
    Host     = $u.Host
    Port     = if ($u.Port -gt 0) { $u.Port } else { 5432 }
    Db       = $u.AbsolutePath.TrimStart('/')
    User     = [uri]::UnescapeDataString($userInfo[0])
    Password = if ($userInfo.Length -gt 1) { [uri]::UnescapeDataString($userInfo[1]) } else { "" }
  }
}
$ro = Parse-PgUrl (Get-EnvValue "ERP_DATABASE_URL_RO")
$rw = Parse-PgUrl (Get-EnvValue "CHAT_DATABASE_URL")
if ($ro.User -ne "chatbot_ro") { throw "ERP_DATABASE_URL_RO must use user chatbot_ro (found '$($ro.User)')." }
if ($rw.User -ne "chatbot_rw") { throw "CHAT_DATABASE_URL must use user chatbot_rw (found '$($rw.User)')." }
if (-not $ro.Password -or -not $rw.Password) { throw "Both connection strings in .env need a password." }
if ($ro.Password -match "CHANGE_ME" -or $rw.Password -match "CHANGE_ME") { throw "Replace CHANGE_ME in .env with real passwords first." }
if ($ro.Password.Contains("'") -or $rw.Password.Contains("'")) { throw "Passwords must not contain a single quote (') for this script." }
$erpDb = $ro.Db

# --- admin password (never stored) ---------------------------------------------------------
if ($null -eq $AdminPassword) { $AdminPassword = Read-Host "Password for Postgres admin user '$AdminUser'" -AsSecureString }
$secure = $AdminPassword
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
$h = $ro.Host; $p = $ro.Port

function Invoke-Psql([string[]]$psqlArgs) {
  & $psql -h $h -p $p -U $AdminUser -v ON_ERROR_STOP=1 @psqlArgs
  if ($LASTEXITCODE -ne 0) { throw "psql failed (exit $LASTEXITCODE)." }
}

try {
  Write-Host "`n[1/4] Checking the ERP database '$erpDb' exists..."
  $exists = & $psql -h $h -p $p -U $AdminUser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$erpDb'"
  if ("$exists".Trim() -ne "1") { throw "Database '$erpDb' does not exist. Create it and restore the ERP dump first." }
  $tables = & $psql -h $h -p $p -U $AdminUser -d $erpDb -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"
  Write-Host "      '$erpDb' has $("$tables".Trim()) tables in schema public."
  if ([int]"$tables".Trim() -lt 10) { Write-Warning "Very few tables - was the ERP dump restored?" }

  Write-Host "[2/4] Creating roles and the chat database..."
  Invoke-Psql @("-d", $erpDb, "-f", (Join-Path $root "sql\01-chatbot-ro-role.sql"))
  Invoke-Psql @("-d", $erpDb, "-f", (Join-Path $root "sql\02-chatbot-db.sql"))

  Write-Host "[3/4] Setting role passwords from .env..."
  Invoke-Psql @("-d", "postgres", "-c", "ALTER ROLE chatbot_ro WITH PASSWORD '$($ro.Password)'")
  Invoke-Psql @("-d", "postgres", "-c", "ALTER ROLE chatbot_rw WITH PASSWORD '$($rw.Password)'")

  Write-Host "[4/4] Verifying..."
  $env:PGPASSWORD = $ro.Password
  & $psql -h $h -p $p -U chatbot_ro -d $erpDb -tAc "SELECT 'chatbot_ro can read: ' || count(*) || ' tables visible' FROM information_schema.tables WHERE table_schema='public'"
  $write = & $psql -h $h -p $p -U chatbot_ro -d $erpDb -tAc "CREATE TABLE public._probe(x int)" 2>&1
  if ("$write" -match "permission denied|read-only") { Write-Host "      chatbot_ro cannot write (good)." }
  else { throw "chatbot_ro was able to write! Do not run the service. Output: $write" }
  $env:PGPASSWORD = $rw.Password
  & $psql -h $h -p $p -U chatbot_rw -d $rw.Db -tAc "SELECT 'chatbot_rw can connect to ' || current_database()"

  Write-Host "`nDone. Next:  bun run db:migrate:chat   then   bun run dev:service" -ForegroundColor Green
}
finally {
  Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
}
