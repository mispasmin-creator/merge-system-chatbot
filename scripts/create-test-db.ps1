<#
  Creates a LOCAL TEST copy of the ERP database filled with FAKE data, then sets up the chatbot's
  logins and chat tables. Use this when you do not have the company's real ERP database.

  Steps:
    1. Creates the ERP database named in ERP_DATABASE_URL_RO (default `passary`)
    2. Builds the ERP tables from prisma/erp.prisma
    3. Loads fake data (scripts/test-data/make-seed.ts): 2 logins (testadmin, testuser) and ~370 rows
    4. Runs scripts/setup-local-db.ps1 (read-only role, chat database, passwords from .env)
    5. Creates the chat tables (bun run db:migrate:chat)

  SAFETY: it refuses to run if the target database already exists. It will never modify or
  overwrite a database that is already there, so it cannot damage real data. To redo a test
  database, drop it yourself first (DROP DATABASE passary;).

  Usage (repo root):
    powershell -ExecutionPolicy Bypass -File scripts\create-test-db.ps1
#>
param(
  [string]$PgBin = "",
  [string]$AdminUser = "postgres"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"
if (-not (Test-Path $envFile)) { throw ".env not found at $envFile" }

if (-not $PgBin) {
  $candidates = Get-ChildItem "C:\Program Files\PostgreSQL" -Directory -ErrorAction SilentlyContinue |
    Sort-Object { [int]($_.Name -replace '\D', '0') } -Descending
  foreach ($c in $candidates) {
    if (Test-Path (Join-Path $c.FullName "bin\psql.exe")) { $PgBin = Join-Path $c.FullName "bin"; break }
  }
}
$psql = Join-Path $PgBin "psql.exe"
if (-not (Test-Path $psql)) { throw "psql.exe not found. Pass -PgBin 'C:\Program Files\PostgreSQL\<version>\bin'." }

$line = Get-Content $envFile | Where-Object { $_ -match "^\s*ERP_DATABASE_URL_RO\s*=" } | Select-Object -First 1
if (-not $line) { throw "ERP_DATABASE_URL_RO missing from .env" }
$u = [System.Uri](($line -replace "^\s*ERP_DATABASE_URL_RO\s*=\s*", "").Trim().Trim('"').Trim("'") -replace '^postgres(ql)?://', 'http://')
$dbHost = $u.Host; $dbPort = if ($u.Port -gt 0) { $u.Port } else { 5432 }
$erpDb = $u.AbsolutePath.TrimStart('/')
if ($erpDb -notmatch '^[A-Za-z0-9_]+$') { throw "Unexpected database name '$erpDb'." }

# Admin password: PG_ADMIN_PASSWORD in .env if present (local dev convenience, never printed),
# otherwise prompt. Remove it from .env once the test database is created.
$adminLine = Get-Content $envFile | Where-Object { $_ -match "^\s*PG_ADMIN_PASSWORD\s*=" } | Select-Object -First 1
$adminPlain = if ($adminLine) { ($adminLine -replace "^\s*PG_ADMIN_PASSWORD\s*=\s*", "").Trim().Trim('"').Trim("'") } else { "" }
if ($adminPlain) {
  $secure = ConvertTo-SecureString $adminPlain -AsPlainText -Force
  Write-Host "Using PG_ADMIN_PASSWORD from .env."
} else {
  $secure = Read-Host "Password for Postgres admin user '$AdminUser'" -AsSecureString
}
Remove-Variable adminPlain, adminLine -ErrorAction SilentlyContinue
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("chatbot-testdb-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmp | Out-Null

function Run-Psql([string[]]$psqlArgs) {
  & $psql -h $dbHost -p $dbPort -U $AdminUser -v ON_ERROR_STOP=1 -q @psqlArgs
  if ($LASTEXITCODE -ne 0) { throw "psql failed (exit $LASTEXITCODE)." }
}

try {
  Write-Host "`n[1/5] Checking that database '$erpDb' does not already exist..."
  $exists = & $psql -h $dbHost -p $dbPort -U $AdminUser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$erpDb'"
  if ($LASTEXITCODE -ne 0) { throw "Could not connect to Postgres as '$AdminUser' (wrong admin password?)." }
  if ("$exists".Trim() -eq "1") {
    throw "Database '$erpDb' already exists, so this script will not touch it. If it is a throwaway test DB, drop it first; if it is real data, use scripts\setup-local-db.ps1 instead."
  }
  Run-Psql @("-d", "postgres", "-c", "CREATE DATABASE $erpDb")

  Write-Host "[2/5] Building ERP tables from prisma/erp.prisma..."
  $schemaSql = Join-Path $tmp "erp-schema.sql"
  Push-Location $root
  try {
    & node_modules\.bin\prisma.cmd migrate diff --from-empty --to-schema-datamodel prisma/erp.prisma --script | Out-File -FilePath $schemaSql -Encoding utf8
    if ($LASTEXITCODE -ne 0) { throw "prisma migrate diff failed." }
  } finally { Pop-Location }
  Run-Psql @("-d", $erpDb, "-f", $schemaSql)

  Write-Host "[3/5] Loading fake test data..."
  $seedSql = Join-Path $tmp "seed.sql"
  Push-Location $root
  try {
    & bun scripts\test-data\make-seed.ts | Out-File -FilePath $seedSql -Encoding utf8
    if ($LASTEXITCODE -ne 0) { throw "seed generation failed." }
  } finally { Pop-Location }
  Run-Psql @("-d", $erpDb, "-f", $seedSql)
  $n = & $psql -h $dbHost -p $dbPort -U $AdminUser -d $erpDb -tAc "SELECT (SELECT count(*) FROM order_receipt) || ' orders, ' || (SELECT count(*) FROM purchase_indent) || ' indents, ' || (SELECT count(*) FROM login) || ' logins'"
  Write-Host "      Loaded: $("$n".Trim())"

  Write-Host "[4/5] Creating chatbot roles and chat database..."
  & (Join-Path $PSScriptRoot "setup-local-db.ps1") -PgBin $PgBin -AdminUser $AdminUser -AdminPassword $secure

  Write-Host "[5/5] Creating chat tables..."
  Push-Location $root
  try {
    & bun run db:migrate:chat
    if ($LASTEXITCODE -ne 0) { throw "db:migrate:chat failed." }
  } finally { Pop-Location }

  Write-Host "`nTest database ready. Next:  bun run dev:service" -ForegroundColor Green
  Write-Host "Test logins in the ERP 'login' table: id 1 = testadmin (sees everything), id 2 = testuser (Purab firm only)."
}
finally {
  Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
