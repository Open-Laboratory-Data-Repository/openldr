# OpenLDR CE one-line installer (Windows PowerShell).
#   irm https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr/main/install/install.ps1 | iex
# Flags (download the script first to pass these  -  see bottom of this file):
#   -Dir <path>        install dir (default ./openldr)
#   -Version <tag>      image tag (default latest - the moving tag; "auto" resolves the newest release)
#   -ServerName <host>  public hostname (default localhost)
#   -HttpPort <n>       gateway HTTP port (default 80)
#   -HttpsPort <n>      gateway HTTPS port (default 443)
#   -NoStart / -NoPull
#   -Seedless           empty first run  -  skips the seeded sample dashboard + demo data
#                       (the default seeds them so a fresh install comes up populated; fresh install only)
#   -ReadyTimeout <n>   post-start readiness wait in seconds (default 180; 0 disables)
#   -TargetDb postgres|mssql|mysql (default postgres  -  selects the external analytics/target DB)
#   -MssqlDemo (spin up a bundled MSSQL container for evaluation; implies -TargetDb mssql)
#   -MssqlHost/-MssqlPort/-MssqlDatabase/-MssqlUser/-MssqlPassword (BYO MSSQL connection  -
#     required when -TargetDb mssql without -MssqlDemo; keep the password free of '#', spaces,
#     or quote characters  -  they confuse Docker Compose's .env reader)
#   -MssqlEncrypt true|false (default false), -MssqlTrustCert true|false (default true)
#   -MysqlDemo (spin up a bundled MySQL container for evaluation; implies -TargetDb mysql)
#   -MysqlHost/-MysqlPort/-MysqlDatabase/-MysqlUser/-MysqlPassword (BYO MySQL connection  -
#     required when -TargetDb mysql without -MysqlDemo; keep the password free of '#', spaces,
#     or quote characters  -  they confuse Docker Compose's .env reader)
#   -MysqlSsl true|false (default false)
#   -Auth local|keycloak (sign-in for a new install. local keeps OpenLDR's own accounts and runs
#     no Keycloak. Without it the installer asks when it has a console, and otherwise uses local.
#     A re-run keeps the mode the install was made with.)
#   -WrapperOnly (with -Dir, required: rewrite openldr.ps1 in an existing install folder and
#     nothing else. For an install upgraded by the documented steps. Unproven: never run.)
#   -Restore <backup.tar> (make a new install from a backup that `openldr backup export` or
#     Settings > Backups wrote. -Dir must be new or empty. The release, keys, sign-in and warehouse
#     come from the backup, so -Version, -Auth and -TargetDb are refused. Unproven: never run.)
param(
  [string]$Dir = "./openldr",
  # Default is the moving `latest` tag because no release has published latest.json yet - the
  # releases-latest asset URL below 404s today, and defaulting to `auto` would break the
  # advertised one-line install for everyone. Flip this default to "auto" once the first release
  # publishes latest.json. `-Version auto` already works and resolves a concrete version.
  [string]$Version = "latest",
  [string]$ServerName = "localhost",
  [string]$Letsencrypt = "",
  [int]$HttpPort = 80,
  [int]$HttpsPort = 443,
  [int]$ReadyTimeout = 180,
  [switch]$NoStart,
  [switch]$NoPull,
  [switch]$Seedless,
  [ValidateSet('postgres','mssql','mysql')]
  [string]$TargetDb = 'postgres',
  [switch]$MssqlDemo,
  [string]$MssqlHost = '',
  [string]$MssqlPort = '1433',
  [string]$MssqlDatabase = 'openldr_target',
  [string]$MssqlUser = '',
  [string]$MssqlPassword = '',
  [ValidateSet('true','false')]
  [string]$MssqlEncrypt = 'false',
  [ValidateSet('true','false')]
  [string]$MssqlTrustCert = 'true',
  [switch]$MysqlDemo,
  [string]$MysqlHost = '',
  [string]$MysqlPort = '3306',
  [string]$MysqlDatabase = 'openldr_target',
  [string]$MysqlUser = '',
  [string]$MysqlPassword = '',
  [ValidateSet('true','false')]
  [string]$MysqlSsl = 'false',
  # Empty until -Auth, the existing .env, or the question below decides it. Checked by hand below,
  # not with ValidateSet: PowerShell applies ValidateSet to every later assignment too, and an
  # existing install's .env may say `oidc`.
  [string]$Auth = '',
  # A backup .tar to make a new install from (design 2026-12-11-openldr-backup).
  [string]$Restore = '',
  # With -Dir (required): rewrite openldr.ps1 in an existing install folder and change nothing else.
  [switch]$WrapperOnly
)

if ($Auth -and (@('local', 'keycloak') -notcontains $Auth)) {
  Write-Error "X -Auth must be 'local' or 'keycloak' (got '$Auth')"
  exit 2
}

# The `openldr` operator CLI wrapper — see the matching block in install/install.sh.
# Single-quoted here-string so $args and $LASTEXITCODE are written literally, not expanded at
# install time. The closing '@ must be at column 0.
# No -u here on purpose: the sh wrapper adds `-u "$(id -u):$(id -g)"` because a Linux bind mount
# carries host ownership through and the image's default uid (10001) can't write to ./data.
# Windows does not enforce that ownership check on bind mounts, and there is no `id` command to
# resolve the flag's value — adding -u here would just break the wrapper. Leave it out.
# It signs in with an access key only: no password is asked for in PowerShell. The body must stay
# the same as the PSWRAPPER block in install/install.sh; packages/release/src/shell.test.ts checks.
# Unproven: written on Linux, where nothing can run PowerShell.
$wrapper = @'
# OpenLDR operator CLI. Runs inside the api container.
# Files must live under .\data (mounted at /data) - e.g. .\openldr.ps1 ingest data/bundle.json
# Signing in: on Windows the CLI signs in with an access key, set in OPENLDR_KEY. `-e NAME` with no
# value copies NAME from this window's environment, so the key is never on a command line.
# Unproven: this was written on Linux, where nothing can run PowerShell.
if ($args.Count -gt 0 -and $args[0] -eq 'login') {
  [Console]::Error.WriteLine('On Windows the CLI signs in with an access key. Set it in OPENLDR_KEY.')
  exit 1
}
if ((Test-Path Env:OPENLDR_KEY_FILE) -and -not (Test-Path Env:OPENLDR_KEY)) {
  [Console]::Error.WriteLine('OPENLDR_KEY_FILE is not read on Windows. Set OPENLDR_KEY.')
  exit 1
}
# docker compose finds the stack from the working folder, so it runs from this script's own folder,
# the install it belongs to, and the caller's folder is put back after. A copy of this script
# elsewhere cannot be traced back to its install: no .env or no docker-compose.yml beside it stops
# here, so an exported OPENLDR_KEY never reaches another project's api.
$here = $PSScriptRoot
if (-not $here) {
  [Console]::Error.WriteLine('Cannot find the folder this script is in, so the install it belongs to is not known.')
  exit 1
}
if (-not (Test-Path -LiteralPath (Join-Path $here '.env') -PathType Leaf) -or -not (Test-Path -LiteralPath (Join-Path $here 'docker-compose.yml') -PathType Leaf)) {
  [Console]::Error.WriteLine("This script must stay in its install folder, or be a link to it. $here has no .env or no docker-compose.yml.")
  exit 1
}
$pass = @()
foreach ($name in 'OPENLDR_KEY', 'OPENLDR_URL', 'OPENLDR_ALLOW_PLAIN_HTTP') {
  if (Test-Path "Env:$name") { $pass += '-e', $name }
}
$caller = Get-Location
Set-Location -LiteralPath $here
try {
  docker compose exec -T @pass -w / api node /app/cli/dist/index.js $args
  $code = $LASTEXITCODE
} finally {
  Set-Location -LiteralPath $caller.Path
}
exit $code
'@

# -WrapperOnly: an upgrade by the documented steps leaves the old wrapper on disk, which hands in
# no key. This writes openldr.ps1 and does nothing else: no download, no .env change, no compose
# file, no Docker check, no start. Unproven: nothing on the Linux build machine runs PowerShell.
# Writes openldr.ps1 to a temporary file in the same folder, then moves it over the old one, as the
# sh installer does: a link is replaced by a real file, and a failed write leaves the old wrapper.
# Stops with a message and exit 1 when it cannot, whatever $ErrorActionPreference is.
#
# Move-Item onto an existing folder moves the file inside it, like mv. So a link named openldr.ps1 to
# a folder is deleted first, without following it, and a real folder is refused. A link to a file is
# left for Move-Item -Force to replace, as the sh installer leaves it for mv. When the move fails after
# a link was deleted, the temporary file is kept and the message names it.
# By reading only: unproven, nothing on the Linux build machine runs PowerShell.
function Write-Wrapper {
  $target = Join-Path $Dir 'openldr.ps1'
  $temp = Join-Path $Dir ".openldr.ps1.$PID.tmp"
  $existing = Get-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue
  if ($existing -and -not $existing.LinkType -and $existing.PSIsContainer) {
    Write-Host "X $target is a folder, not the wrapper. Remove or rename it, then run the installer again." -ForegroundColor Red
    exit 1
  }
  $removedLink = $false
  try {
    Set-Content -LiteralPath $temp -Value $wrapper -Encoding utf8 -ErrorAction Stop
    if ($existing -and $existing.LinkType -and $existing.PSIsContainer) {
      # This deletes the link itself. Remove-Item on a link to a folder can ask about its contents.
      [System.IO.Directory]::Delete($existing.FullName)
      $removedLink = $true
    }
    Move-Item -LiteralPath $temp -Destination $target -Force -ErrorAction Stop
  } catch {
    if ($removedLink) {
      Write-Host "X Could not write $target. The link that was there was removed. The new wrapper is in $temp. Rename it to $target." -ForegroundColor Red
      exit 1
    }
    Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
    Write-Host "X Could not write $target. The wrapper that was there is unchanged." -ForegroundColor Red
    exit 1
  }
}

if ($WrapperOnly) {
  $other = @($PSBoundParameters.Keys | Where-Object { $_ -ne 'Dir' -and $_ -ne 'WrapperOnly' })
  if ($other.Count -gt 0) {
    Write-Host "X -WrapperOnly takes no other option than -Dir (got -$($other[0]))." -ForegroundColor Red
    exit 2
  }
  if (-not $PSBoundParameters.ContainsKey('Dir')) {
    Write-Error "X -WrapperOnly needs -Dir <the install folder>, so a fresh install is never made by accident."
    exit 2
  }
  if (-not (Test-Path -LiteralPath "$Dir/.env" -PathType Leaf) -or -not (Test-Path -LiteralPath "$Dir/docker-compose.yml" -PathType Leaf)) {
    Write-Error "X $Dir is not an OpenLDR install folder: it has no .env or no docker-compose.yml."
    exit 2
  }
  Write-Wrapper
  Write-Host "OK Rewrote openldr.ps1 in $Dir. Nothing else was changed."
  exit 0
}

# The Compose project name for an install folder: its leaf name plus a short hash of its absolute
# path. Compose's own default (the leaf name alone) collides whenever two installs share a leaf
# name, such as two "./openldr" installs from different parent paths on one Docker host. The folder
# must exist: Resolve-Path works whether $d is relative or absolute.
# The sign-in mode an install's .env starts: its first AUTH_ADAPTER value. No line means keycloak,
# the server's default. A restore checks its Keycloak dump with this same rule.
function Get-EnvAuth([string]$text) {
  if ($text -match '(?m)^AUTH_ADAPTER=(.+?)\s*$') { return $Matches[1].Trim() }
  return 'keycloak'
}

function Get-ProjectName([string]$d) {
  $resolvedDir = (Resolve-Path -LiteralPath $d).Path
  $leaf = (Split-Path -Leaf $resolvedDir).ToLower() -replace '[^a-z0-9_-]', '-'
  $leaf = $leaf.Trim('-')
  if ([string]::IsNullOrWhiteSpace($leaf)) { $leaf = "openldr" }
  $md5 = [System.Security.Cryptography.MD5]::Create()
  try { $hashBytes = $md5.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($resolvedDir.ToLower())) } finally { $md5.Dispose() }
  $hashHex = -join ($hashBytes[0..3] | ForEach-Object { $_.ToString("x2") })
  return "$leaf-$hashHex"
}

# -Restore: a new install from a backup (design 2026-12-11-openldr-backup). The backup's .env and
# trusted certificates go in first, so the rest of this script runs as a re-run of that install: its
# release, ports, sign-in and keys all come from the backup. The databases and stored files go back
# in step 4, before the api first starts. See the matching block in install/install.sh.
$restoreSrc = $null
$restoreTmp = $null
$restoreTop = $null
if ($Restore) {
  $refused = @('Version', 'Auth', 'TargetDb', 'MssqlDemo', 'MysqlDemo', 'NoStart', 'Seedless') | Where-Object { $PSBoundParameters.ContainsKey($_) } | Select-Object -First 1
  if ($refused) {
    Write-Host "X -Restore takes the release, keys, sign-in and warehouse from the backup, so it cannot be used with -$refused." -ForegroundColor Red
    exit 2
  }
  if (-not (Test-Path -LiteralPath $Restore -PathType Leaf)) { Write-Host "X There is no backup file at $Restore." -ForegroundColor Red; exit 2 }
  if ((Test-Path -LiteralPath $Dir) -and (-not (Test-Path -LiteralPath $Dir -PathType Container) -or (Get-ChildItem -LiteralPath $Dir -Force | Select-Object -First 1))) {
    Write-Host "X $Dir is not empty. A restore makes a new install, so give -Dir a new or empty folder." -ForegroundColor Red
    exit 2
  }
  $restoreTop = & tar -tf $Restore 2>$null | ForEach-Object { if ($_ -match '^([^/]+)/COMPLETE$') { $Matches[1] } } | Select-Object -First 1
  if (-not $restoreTop) {
    Write-Host "X $Restore is not a complete OpenLDR backup: it has no COMPLETE file. Use one that Settings > Backups or 'openldr backup list' shows as complete." -ForegroundColor Red
    exit 2
  }
  $restoreMadeDir = -not (Test-Path -LiteralPath $Dir)
  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  $restoreTmp = Join-Path (Resolve-Path -LiteralPath $Dir).Path '.restore'
  # A refusal before anything starts: the unpacked backup holds the install's keys, so it goes,
  # and so does the folder when this run made it. A re-run can then use the same folder.
  function Stop-Restore([string]$Message) {
    Write-Host "X $Message" -ForegroundColor Red
    Remove-Item -LiteralPath $restoreTmp -Recurse -Force -ErrorAction SilentlyContinue
    if ($restoreMadeDir -and -not (Get-ChildItem -LiteralPath $Dir -Force | Select-Object -First 1)) { Remove-Item -LiteralPath $Dir -Force -ErrorAction SilentlyContinue }
    exit 1
  }
  New-Item -ItemType Directory -Path $restoreTmp | Out-Null
  & tar -xf $Restore -C $restoreTmp $restoreTop
  if ($LASTEXITCODE -ne 0) { Stop-Restore "Could not unpack $Restore." }
  $restoreSrc = Join-Path $restoreTmp $restoreTop
  foreach ($f in @('COMPLETE', 'install/.env', 'globals.sql', 'databases.txt', 'storage.txt')) {
    if (-not (Test-Path -LiteralPath (Join-Path $restoreSrc $f) -PathType Leaf)) { Stop-Restore "The backup has no $f." }
  }
  # Every database it names, with its dump, before anything starts: a backup that names none would
  # otherwise start a blank install as if it were restored.
  $restoreDbs = @([System.IO.File]::ReadAllLines((Join-Path $restoreSrc 'databases.txt')) | ForEach-Object { $_.Trim() } | Where-Object { $_ })
  if ($restoreDbs.Count -eq 0) { Stop-Restore "The backup's databases.txt names no database." }
  # Only the databases a backup writes, each once. openldr and openldr_target are always there, and
  # keycloak when the backed-up install used it: a list without one would restore half an install.
  foreach ($db in $restoreDbs) {
    if ($db -cnotin @('openldr', 'openldr_target', 'keycloak')) { Stop-Restore "The backup's databases.txt names a database that is not allowed: $db" }
    if (@($restoreDbs | Where-Object { $_ -ceq $db }).Count -ne 1) { Stop-Restore "The backup's databases.txt names the $db database twice." }
    if (-not (Test-Path -LiteralPath (Join-Path $restoreSrc "$db.dump") -PathType Leaf)) { Stop-Restore "The backup has no $db.dump." }
  }
  # Keycloak runs when the install's sign-in is not local (Get-EnvAuth, the rule the start uses), or
  # when COMPOSE_PROFILES names it, read as the backup writer reads it. Either one needs its dump.
  $restoreEnvText = [System.IO.File]::ReadAllText((Join-Path $restoreSrc 'install/.env'))
  function Get-RestoreEnvValue([string]$Key) {
    $found = [regex]::Matches($restoreEnvText, "(?m)^\s*$([regex]::Escape($Key))\s*=([^\r\n]*)")
    if ($found.Count -eq 0) { return '' }
    $v = $found[$found.Count - 1].Groups[1].Value.Trim()
    if ($v.Length -ge 2 -and (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'")))) { $v = $v.Substring(1, $v.Length - 2) }
    return $v
  }
  $restoreNeed = @('openldr', 'openldr_target')
  if ((Get-EnvAuth $restoreEnvText) -cne 'local' -or (@((Get-RestoreEnvValue 'COMPOSE_PROFILES') -split ',' | ForEach-Object { $_.Trim() }) -ccontains 'keycloak')) { $restoreNeed += 'keycloak' }
  foreach ($db in $restoreNeed) {
    if ($restoreDbs -cnotcontains $db) { Stop-Restore "The backup's databases.txt does not name the $db database." }
  }
  $restoreEnv = [System.IO.File]::ReadAllText((Join-Path $restoreSrc 'install/.env'))
  # The self-update helper runs on Linux hosts only, so it is left out here.
  if ($restoreEnv -match '(?m)^COMPOSE_FILE=.*docker-compose\.updater\.yml') {
    $restoreEnv = [regex]::Replace($restoreEnv, '(?m)^COMPOSE_FILE=([^\r\n]*)', {
      param($m)
      $kept = @($m.Groups[1].Value -split ':' | Where-Object { $_ -and $_ -ne 'docker-compose.updater.yml' })
      if ($kept.Count -gt 0) { "COMPOSE_FILE=$($kept -join ':')" } else { '' }
    })
    Write-Host "-> The backed-up install had the self-update helper. It runs on Linux hosts only, so it is off here."
  }
  # -HttpPort and -HttpsPort, when given, replace the backup's ports, so a drill can run beside the
  # live install.
  if ($PSBoundParameters.ContainsKey('HttpPort')) { $restoreEnv = $restoreEnv -creplace '(?m)^GATEWAY_HTTP_PORT=[^\r\n]*', "GATEWAY_HTTP_PORT=$HttpPort" }
  if ($PSBoundParameters.ContainsKey('HttpsPort')) { $restoreEnv = $restoreEnv -creplace '(?m)^GATEWAY_HTTPS_PORT=[^\r\n]*', "GATEWAY_HTTPS_PORT=$HttpsPort" }
  # The release the backup was made with, from version.txt. The .env may say `latest`, which would
  # start a newer release on the restored data.
  $restoreVersion = ([System.IO.File]::ReadAllText((Join-Path $restoreSrc 'version.txt'))).Trim()
  if ($restoreVersion -cnotmatch '^[0-9A-Za-z._-]+$') { Stop-Restore "The backup's version.txt does not name a release." }
  if ($restoreEnv -cmatch '(?m)^OPENLDR_VERSION=') {
    $restoreEnv = $restoreEnv -creplace '(?m)^OPENLDR_VERSION=[^\r\n]*', "OPENLDR_VERSION=$restoreVersion"
  } else {
    if ($restoreEnv -and -not $restoreEnv.EndsWith("`n")) { $restoreEnv += "`n" }
    $restoreEnv += "OPENLDR_VERSION=$restoreVersion`n"
  }
  # This folder's own Compose project name: a restore drill on the same host must never share
  # database or storage volumes with the install the backup came from.
  $restoreProject = Get-ProjectName $Dir
  # Compose takes COMPOSE_PROJECT_NAME from the environment before .env. Fix it here, so the volume
  # check and every container and DROP below name the same project.
  $env:COMPOSE_PROJECT_NAME = $restoreProject
  if ($restoreEnv -cmatch '(?m)^COMPOSE_PROJECT_NAME=') {
    $restoreEnv = $restoreEnv -creplace '(?m)^COMPOSE_PROJECT_NAME=[^\r\n]*', "COMPOSE_PROJECT_NAME=$restoreProject"
  } else {
    if ($restoreEnv -and -not $restoreEnv.EndsWith("`n")) { $restoreEnv += "`n" }
    $restoreEnv += "COMPOSE_PROJECT_NAME=$restoreProject`n"
  }
  [System.IO.File]::WriteAllText((Join-Path (Resolve-Path -LiteralPath $Dir).Path '.env'), $restoreEnv, (New-Object System.Text.UTF8Encoding $false))
  $restoreTrust = Join-Path $restoreSrc 'install/config/trust'
  if (Test-Path -LiteralPath $restoreTrust -PathType Container) {
    New-Item -ItemType Directory -Force -Path "$Dir/config" | Out-Null
    Copy-Item -LiteralPath $restoreTrust -Destination "$Dir/config/trust" -Recurse
    # The certificates are already in their new place, so the old central file is never copied.
    New-Item -ItemType File -Force -Path "$Dir/config/trust/.migrated" | Out-Null
  }
  Write-Host "-> Restoring backup $restoreTop into $Dir"
} elseif (Test-Path -LiteralPath (Join-Path $Dir '.restore') -PathType Container) {
  # A restore stopped part way. Its .env is in place, but the data is not all back: starting it would
  # run the api on half a database.
  Write-Host "X $Dir holds a restore that did not finish. In that folder run:`n    docker compose -p $(Get-ProjectName $Dir) down -v`n  Then empty the folder and run the restore again." -ForegroundColor Red
  exit 2
}

# Resolve `auto` to a concrete published version, so .env records exactly what this lab runs.
if ($Version -eq "auto") {
  $latestUrl = "https://github.com/Open-Laboratory-Data-Repository/openldr/releases/latest/download/latest.json"
  Write-Host "Resolving the newest release..."
  # `irm | iex` runs this as a script BLOCK, not a file, so $PSScriptRoot is empty and a local
  # sibling file cannot be dot-sourced. Reuse the same raw-GitHub source everything else in this
  # installer downloads from, falling back to it only when the local file isn't there -- so a
  # downloaded/cloned copy still dot-sources the sibling file directly, with no network round-trip.
  $libLocal = $null
  if ($PSScriptRoot) {
    $candidate = Join-Path $PSScriptRoot "lib/Resolve-Version.ps1"
    if (Test-Path $candidate) { $libLocal = $candidate }
  }
  if ($libLocal) {
    . $libLocal
  } else {
    $repoRawForLib = "https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr/main"
    $libUrl = "$repoRawForLib/install/lib/Resolve-Version.ps1"
    try {
      # Run the downloaded content IN MEMORY. Saving it to a .ps1 and dot-sourcing it is blocked
      # under the LocalMachine default execution policy (Restricted) with "running scripts is
      # disabled on this system" - and the catch here would have reported that as a download
      # failure, which the operator cannot act on. Invoke-Expression on the response body is the
      # same mechanism that makes the advertised `irm | iex` one-liner work at all. It also
      # removes the temp file, so there is nothing left behind if this run dies mid-way.
      Invoke-Expression ((Invoke-WebRequest -Uri $libUrl -UseBasicParsing).Content)
    } catch {
      Write-Error "Could not load Resolve-Version.ps1 from $libUrl : $($_.Exception.Message)"
      exit 1
    }
  }
  $resolved = Resolve-OpenLdrVersion -Url $latestUrl
  if (-not $resolved) {
    Write-Error "Could not resolve the newest release from $latestUrl"
    Write-Host  "Pass a version explicitly, e.g.:  -Version 0.1.0"
    Write-Host  "(-Version latest tracks the moving tag instead, which is fine for a demo but"
    Write-Host  " means an upgrade is unbounded.)"
    exit 1
  }
  $Version = $resolved
  Write-Host "Newest release: $Version"
}

$ErrorActionPreference = "Stop"
$RepoRaw = "https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr/main"
$envPath = "$Dir/.env"

# An existing .env (from a prior run in this dir) is never overwritten below, so its
# GATEWAY_*_PORT/SERVER_NAME are what will actually be used  -  adopt them instead of
# re-deriving from (possibly stale/different) CLI args, so everything we compute from
# here on (Origin, redirect registration, port-conflict check) matches reality.
$envExists = Test-Path $envPath
if ($envExists) {
  $existingEnv = Get-Content $envPath -Raw
  if ($existingEnv -match '(?m)^GATEWAY_HTTP_PORT=(\d+)')     { $HttpPort   = [int]$Matches[1] }
  if ($existingEnv -match '(?m)^GATEWAY_HTTPS_PORT=(\d+)')    { $HttpsPort  = [int]$Matches[1] }
  if ($existingEnv -match '(?m)^SERVER_NAME=(.+?)\s*$')       { $ServerName = $Matches[1].Trim() }
  if ($existingEnv -match '(?m)^TARGET_STORE_ADAPTER=(.+?)\s*$') {
    $existingAdapter = $Matches[1].Trim()
    if ($existingAdapter -eq 'mssql') {
      $TargetDb = 'mssql'
      if ($existingEnv -match '(?m)^MSSQL_HOST=(.+?)\s*$') {
        $existingMssqlHost = $Matches[1].Trim()
        $MssqlHost = $existingMssqlHost
        # host 'mssql' is the managed-demo signature -> re-enable the overlay on re-runs
        if ($existingMssqlHost -eq 'mssql') { $MssqlDemo = $true }
      }
    }
    if ($existingAdapter -eq 'mysql') {
      $TargetDb = 'mysql'
      if ($existingEnv -match '(?m)^MYSQL_HOST=(.+?)\s*$') {
        $existingMysqlHost = $Matches[1].Trim()
        $MysqlHost = $existingMysqlHost
        # host 'mysql' is the managed-demo signature -> re-enable the overlay on re-runs
        if ($existingMysqlHost -eq 'mysql') { $MysqlDemo = $true }
      }
    }
  }
  # An existing install keeps its sign-in mode. The database records the mode it first started
  # with and refuses another. No AUTH_ADAPTER line means keycloak: the server's default, and what
  # every install made before -Auth runs.
  $existingAuth = Get-EnvAuth $existingEnv
  if ($Auth -and ($Auth -ne $existingAuth)) {
    Write-Error "X This install uses $existingAuth sign-in. Moving an install between sign-in modes is not supported. To start again with $Auth sign-in, install into a new directory."
    exit 2
  }
  $Auth = $existingAuth
}
if ($HttpsPort -eq 443) { $Origin = "https://$ServerName" } else { $Origin = "https://${ServerName}:$HttpsPort" }

if ($MssqlDemo) { $TargetDb = 'mssql' }
if ($MysqlDemo) { $TargetDb = 'mysql' }

# Managed-demo MSSQL: point the app at the bundled 'mssql' compose service and (below) generate a
# policy-compliant SA password. Developer/Express editions are NOT licensed for production  -  this
# container is for evaluation only.
if ($MssqlDemo) {
  $MssqlHost = 'mssql'
  $MssqlPort = '1433'
  $MssqlDatabase = 'openldr_target'
  $MssqlUser = 'sa'
  $MssqlEncrypt = 'false'
  $MssqlTrustCert = 'true'
}

# Managed-demo MySQL: point the app at the bundled 'mysql' compose service and (below) generate a
# root password. For evaluation only.
if ($MysqlDemo) {
  $MysqlHost = 'mysql'
  $MysqlPort = '3306'
  $MysqlDatabase = 'openldr_target'
  $MysqlUser = 'root'
  $MysqlSsl = 'false'
}

# BYO MSSQL: require connection details before writing .env / starting the stack.
# Fresh install only  -  on a re-run the never-overwritten on-disk .env is authoritative,
# so don't demand flags the operator already provided the first time.
if ((-not $envExists) -and ($TargetDb -eq 'mssql') -and (-not $MssqlDemo)) {
  if ([string]::IsNullOrEmpty($MssqlHost) -or [string]::IsNullOrEmpty($MssqlUser) -or [string]::IsNullOrEmpty($MssqlPassword)) {
    Write-Error "X -TargetDb mssql (BYO) requires -MssqlHost, -MssqlUser, and -MssqlPassword. The target database '$MssqlDatabase' must already exist on your SQL Server."
    exit 2
  }
}

# BYO MySQL: require connection details before writing .env / starting the stack.
# Fresh install only  -  on a re-run the never-overwritten on-disk .env is authoritative,
# so don't demand flags the operator already provided the first time.
if ((-not $envExists) -and ($TargetDb -eq 'mysql') -and (-not $MysqlDemo)) {
  if ([string]::IsNullOrEmpty($MysqlHost) -or [string]::IsNullOrEmpty($MysqlUser) -or [string]::IsNullOrEmpty($MysqlPassword)) {
    Write-Error "X -TargetDb mysql (BYO) requires -MysqlHost, -MysqlUser, and -MysqlPassword. The target database '$MysqlDatabase' must already exist on your MySQL/MariaDB server."
    exit 2
  }
}

if ($Letsencrypt) {
  Write-Host "! Let's Encrypt is only automated by the Linux installer (install.sh --letsencrypt)."
  Write-Host "  On Windows the cert is self-signed; for public TLS run install.sh on the server, or"
  Write-Host "  drop a real fullchain.pem + privkey.pem into $Dir/config/nginx/certs/ and restart."
}

function Die($m) { Write-Error "X $m"; exit 1 }

# Run a native process with stdout/stderr redirected to temp files, then echo them as plain
# text. Because the child writes to FILES rather than PowerShell's streams, its stderr/progress
# (Docker Compose's "... Pulling/Creating") can never be turned into a NativeCommandError
# record  -  so a successful install's console AND Start-Transcript output stay clean under
# Windows PowerShell 5.1 (a bare `& docker ...`, even with 2>&1, still logs those records).
# Success is decided strictly from the process exit code.
# -InputFile gives the child that file as its stdin, byte for byte (a restore's database dumps).
function Invoke-NativeProcessChecked([string]$FilePath, [string[]]$ArgumentList, [string]$ErrorMessage, [string]$WorkingDirectory = (Get-Location).Path, [string]$InputFile = '') {
  $outFile = [System.IO.Path]::GetTempFileName()
  $errFile = [System.IO.Path]::GetTempFileName()
  try {
    $io = @{ RedirectStandardOutput = $outFile; RedirectStandardError = $errFile }
    if ($InputFile) { $io.RedirectStandardInput = $InputFile }
    $p = Start-Process -FilePath $FilePath -ArgumentList $ArgumentList -WorkingDirectory $WorkingDirectory `
      -NoNewWindow -Wait -PassThru @io
    Get-Content -LiteralPath $outFile -ErrorAction SilentlyContinue | ForEach-Object { Write-Host $_ }
    Get-Content -LiteralPath $errFile -ErrorAction SilentlyContinue | ForEach-Object { Write-Host $_ }
    if ($p.ExitCode -ne 0) { Die "$ErrorMessage (exit $($p.ExitCode))" }
  } finally {
    Remove-Item -LiteralPath $outFile, $errFile -Force -ErrorAction SilentlyContinue
  }
}

# 1. Preflight
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Die "Docker is not installed. See https://docs.docker.com/get-docker/" }
docker compose version *> $null; if ($LASTEXITCODE -ne 0) { Die "Docker Compose plugin not found. Update Docker Desktop." }
# docker-compose.yml uses `depends_on` with `required: false`, which needs Compose 2.20 or later.
# An older Compose refuses the file, so stop here, before anything is written. A version this
# cannot read is let through with a warning: refusing it would block a Compose we do not know.
$composeVersion = "$(docker compose version --short 2>$null | Select-Object -First 1)".Trim()
if ($composeVersion -match '^v?(\d+)\.(\d+)') {
  $composeMajor = [int]$Matches[1]; $composeMinor = [int]$Matches[2]
  if ($composeMajor -lt 2 -or ($composeMajor -eq 2 -and $composeMinor -lt 20)) {
    Die "Docker Compose 2.20 or later is needed. This machine has $composeVersion."
  }
} else {
  Write-Host "! Could not read the Docker Compose version ('$composeVersion'). It needs 2.20 or later. Continuing."
}
docker info *> $null; if ($LASTEXITCODE -ne 0) { Die "Docker daemon is not running. Start Docker Desktop and retry." }

# Port-conflict detection  -  fail fast with remediation instead of a confusing failure
# deep inside `docker compose up`. Only for fresh installs: if .env already exists,
# $HttpPort/$HttpsPort above were adopted from it, so "in use" almost certainly means
# this same install's own (already running) stack, not a real conflict.
function Test-PortInUse([int]$Port) {
  # Get-NetTCPConnection catches listeners that Docker Desktop / the WSL relay publish
  # on :: and 0.0.0.0 that a fresh TcpListener bind on 0.0.0.0 can miss (a second
  # default-port install would otherwise scaffold instead of detecting the conflict).
  # Fall back to TcpListener only where the cmdlet is unavailable.
  if (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue) {
    if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) { return $true }
    return $false
  }
  try {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $Port)
    $listener.Start()
    $listener.Stop()
    return $false
  } catch [System.Net.Sockets.SocketException] {
    return $true
  } catch {
    return $false
  }
}
if (-not $envExists) {
  foreach ($p in ($HttpPort, $HttpsPort | Select-Object -Unique)) {
    if (Test-PortInUse $p) {
      Die "Port $p is already in use by another process/service. Free it, or install to different ports, e.g.:`n    -HttpPort 8080 -HttpsPort 8443`n  (download install.ps1 and run it locally with those flags  -  the irm|iex one-liner can't take params)."
    }
  }
}

# Sign-in for a new install. Asked only with a console to answer it; otherwise local.
if (-not $Auth) {
  $Auth = 'local'
  if ([Environment]::UserInteractive -and -not [Console]::IsInputRedirected -and -not [Console]::IsOutputRedirected) {
    Write-Host ""
    Write-Host "How should people sign in?"
    Write-Host "  1) OpenLDR accounts, called local. No Keycloak runs. This is the default."
    Write-Host "  2) Keycloak. Pick this for a sync central."
    $answer = Read-Host "Choose 1 or 2 [1]"
    if ($answer -eq '2' -or $answer -eq 'keycloak') { $Auth = 'keycloak' }
  }
  Write-Host "-> Sign-in: $Auth. To choose without the question, pass -Auth local or -Auth keycloak."
}

# 2. Scaffold
Write-Host "-> Scaffolding $Dir"
New-Item -ItemType Directory -Force -Path "$Dir/config/nginx/certs","$Dir/config/nginx/certs/central","$Dir/config/keycloak","$Dir/data" | Out-Null

# Placeholder for a CENTRAL's certificate, so a lab can trust one without hand-editing compose.
# It must EXIST before `docker compose up`: Docker bind-mounting a missing file silently creates a
# DIRECTORY at that path, and the api then fails to start. Empty is fine and honest — it means
# "no extra CAs trusted yet"; Node accepts an empty NODE_EXTRA_CA_CERTS file (verified on the api
# image's node v22). To trust a central, overwrite this file with its certificate and restart the
# api — no .env or compose edit needed. NEVER use New-Item -Force on it: that truncates a cert an
# operator has already installed.
$centralCa = "$Dir/config/nginx/certs/central/fullchain.pem"
if (-not (Test-Path $centralCa)) { New-Item -ItemType File -Path $centralCa | Out-Null }

# The trusted certificates, changed in Settings > Network and with `openldr trust`. The api mounts
# this folder and reads config/trust/ca.pem. An empty file means nothing extra is trusted.
#
# Once only, an install made before this folder existed brings its central certificate along.
# The marker says that step is done. Without it, a later run would copy the old file again over
# a list the administrator has since changed, and an empty list is a real state. The copy goes
# through a temporary name and the marker is written last, so a run that stops half way copies
# again next time.
New-Item -ItemType Directory -Force -Path "$Dir/config/trust" | Out-Null
$trustCa = "$Dir/config/trust/ca.pem"
$trustMarker = "$Dir/config/trust/.migrated"
if (-not (Test-Path $trustMarker)) {
  if ((Test-Path $centralCa) -and ((Get-Item $centralCa).Length -gt 0)) {
    Copy-Item -Path $centralCa -Destination "$trustCa.tmp" -Force
    Move-Item -Path "$trustCa.tmp" -Destination $trustCa -Force
    Write-Host "-> Copied the central certificate into config/trust/ca.pem. It is now managed in Settings > Network."
  }
  if (-not (Test-Path $trustCa)) { New-Item -ItemType File -Path $trustCa | Out-Null }
  New-Item -ItemType File -Path $trustMarker | Out-Null
}
if (-not (Test-Path $trustCa)) { New-Item -ItemType File -Path $trustCa | Out-Null }
# Only then may .env be moved to the folder, below. A failed step above stops the script.
$trustReady = (Test-Path $trustCa -PathType Leaf) -and (Test-Path $trustMarker)
function Fetch($rel, $out) { Invoke-WebRequest -UseBasicParsing "$RepoRaw/$rel" -OutFile $out }
Fetch "deploy/install/docker-compose.yml" "$Dir/docker-compose.yml"
# The realm is imported by Keycloak only, so a local install does not download it.
if ($Auth -ne 'local') { Fetch "infra/keycloak/openldr-realm.json" "$Dir/config/keycloak/openldr-realm.json" }
Fetch "scripts/init-target-db.sql" "$Dir/config/init-target-db.sql"
# Fetched for every install: the postgres service mounts it whatever the sign-in mode, and Docker
# turns a missing bind-mount source into a directory. Under local it makes an unused database.
Fetch "scripts/init-keycloak-db.sql" "$Dir/config/init-keycloak-db.sql"
Fetch "deploy/install/garage.toml" "$Dir/config/garage.toml"

# The `openldr` operator CLI wrapper. $wrapper and Write-Wrapper are defined near the top, so
# -WrapperOnly can write it.
Write-Wrapper

if ($MssqlDemo) {
  Fetch "deploy/install/docker-compose.mssql.yml" "$Dir/docker-compose.mssql.yml"
  Fetch "scripts/init-target-db-mssql.sql" "$Dir/config/init-target-db-mssql.sql"
}
if ($MysqlDemo) {
  Fetch "deploy/install/docker-compose.mysql.yml" "$Dir/docker-compose.mysql.yml"
  Fetch "scripts/init-target-db-mysql.sql" "$Dir/config/init-target-db-mysql.sql"
}

# Register this deploy's origin as a valid OIDC redirect so studio login works behind the gateway.
# The shipped realm lists localhost + dev URLs; a non-localhost host (or a non-default port) must be
# added or Keycloak rejects the /studio/auth/callback redirect. webOrigins is already "+".
# Keycloak only. Local sign-in has no realm.
$realmPath = "$Dir/config/keycloak/openldr-realm.json"
if ($Auth -ne 'local') {
  $realm = Get-Content $realmPath -Raw
  if ($realm -notmatch [regex]::Escape("`"$Origin/*`"")) {
    $realm = $realm -replace '"redirectUris":\s*\[', "`"redirectUris`": [`"$Origin/*`", "
    Set-Content -Path $realmPath -Value $realm -Encoding ascii
    Write-Host "-> Registered $Origin/* as an OIDC redirect in the realm"
  }
}

# 3. Secrets + cert (never overwrite an existing .env)
# Use a cryptographic RNG (Get-Random is a clock-seeded PRNG, unfit for secrets)
# and sample WITH replacement so characters can repeat.
function Rand {
  $bytes = New-Object 'System.Byte[]' 24
  $rng = [System.Security.Cryptography.RNGCryptoServiceProvider]::new()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  $chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}
# Garage refuses any other format: key ID is GK + 24 hex, secrets are 64 hex.
function Hex([int]$n) {
  $bytes = New-Object 'System.Byte[]' $n
  $rng = [System.Security.Cryptography.RNGCryptoServiceProvider]::new()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  -join ($bytes | ForEach-Object { $_.ToString('x2') })
}

# Pin the openldr-admin service-account secret in the realm import to a per-install value. The
# committed realm ships a well-known dev secret ("openldr-admin-dev-secret") that a real deployment
# must not use; without a matching KEYCLOAK_ADMIN_CLIENT_SECRET in .env the server's identity-admin
# actions (Distributed Sync site enrollment, password reset, force sign-out) fail with a 503. Generate
# one -- reusing the existing .env value on a re-run so the on-disk import stays consistent with what
# the app authenticates with -- substitute it into the realm import, and write it to .env below.
# Both secrets below are Keycloak only. Local sign-in has no realm, no labadmin user and no
# Keycloak admin, so it writes none of this.
$kcAdminSecret = $null
$labAdminPw = $null
if ($Auth -ne 'local') {
if ($envExists) {
  $existingKcLine = (Select-String -Path $envPath -Pattern '^KEYCLOAK_ADMIN_CLIENT_SECRET=').Line
  if ($existingKcLine) { $kcAdminSecret = $existingKcLine -replace '^KEYCLOAK_ADMIN_CLIENT_SECRET=', '' }
}
if (-not $kcAdminSecret) { $kcAdminSecret = Rand }
$realmSecretContent = (Get-Content $realmPath -Raw) -replace 'openldr-admin-dev-secret', $kcAdminSecret
Set-Content -Path $realmPath -Value $realmSecretContent -Encoding ascii

# Same per-install treatment for the seeded human `labadmin` user. The committed realm ships the
# well-known "labadmin" password (marked temporary -> forced change on first login); a real deployment
# must not import that guessable credential. Generate a per-install password -- reusing the existing
# .env value on a re-run so the on-disk import stays consistent -- substitute it into the CREDENTIAL
# value (the "username": "labadmin" line does not match this pattern), and surface it below.
if ($envExists) {
  $existingLabLine = (Select-String -Path $envPath -Pattern '^INITIAL_LAB_ADMIN_PASSWORD=').Line
  if ($existingLabLine) { $labAdminPw = $existingLabLine -replace '^INITIAL_LAB_ADMIN_PASSWORD=', '' }
}
if (-not $labAdminPw) { $labAdminPw = Rand }
$realmLabContent = (Get-Content $realmPath -Raw) -replace '"value": "labadmin"', "`"value`": `"$labAdminPw`""
Set-Content -Path $realmPath -Value $realmLabContent -Encoding ascii
}

if (-not $envExists) {
  $pg = Rand; $kc = Rand; $s3k = "GK$(Hex 12)"; $s3s = Hex 32; $garageRpc = Hex 32; $garageAdmin = Hex 32
  if ($MssqlDemo -and [string]::IsNullOrEmpty($MssqlPassword)) { $MssqlPassword = "$(Rand)Aa1!" }
  if ($MysqlDemo -and [string]::IsNullOrEmpty($MysqlPassword)) { $MysqlPassword = "$(Rand)Aa1" }
  $secretBytes = New-Object 'System.Byte[]' 32
  $rngKey = [System.Security.Cryptography.RNGCryptoServiceProvider]::new()
  try { $rngKey.GetBytes($secretBytes) } finally { $rngKey.Dispose() }
  $secretsKey = [Convert]::ToBase64String($secretBytes)

  # COMPOSE_PROJECT_NAME: Compose's own default (the install dir's leaf name) collides
  # whenever two installs share a leaf dir name (e.g. two "./openldr" installs from
  # different parent paths on the same Docker host). Derive a name that is stable for
  # THIS install dir but unique across install dirs: leaf name + a short hash of the
  # resolved absolute path.
  # Resolve-Path (not Join-Path+GetFullPath) so this works whether $Dir is relative
  # or already absolute  -  the dir exists on disk by now (created in step 2 above).
  $projectName = Get-ProjectName $Dir
  # Seed the sample dashboard + demo data on first boot unless -Seedless was passed.
  $seedOnStart = if ($Seedless) { 'false' } else { 'true' }

  if ($TargetDb -eq 'mssql') {
    $targetDbEnvBlock = @"
TARGET_STORE_ADAPTER=mssql
MSSQL_HOST=$MssqlHost
MSSQL_PORT=$MssqlPort
MSSQL_DATABASE=$MssqlDatabase
MSSQL_USER=$MssqlUser
MSSQL_PASSWORD=$MssqlPassword
MSSQL_ENCRYPT=$MssqlEncrypt
MSSQL_TRUST_SERVER_CERT=$MssqlTrustCert
"@
  } elseif ($TargetDb -eq 'mysql') {
    $targetDbEnvBlock = @"
TARGET_STORE_ADAPTER=mysql
MYSQL_HOST=$MysqlHost
MYSQL_PORT=$MysqlPort
MYSQL_DATABASE=$MysqlDatabase
MYSQL_USER=$MysqlUser
MYSQL_PASSWORD=$MysqlPassword
MYSQL_SSL=$MysqlSsl
"@
  } else {
    $targetDbEnvBlock = @"
TARGET_STORE_ADAPTER=pg
TARGET_DATABASE_URL=postgres://openldr:$pg@postgres:5432/openldr_target
"@
  }

  # Local sign-in writes no OIDC or Keycloak key. The server refuses an empty OIDC_ISSUER_URL, and
  # needs SECRETS_ENCRYPTION_KEY, which is written below for every install. A Keycloak install
  # writes the same keys as before, plus COMPOSE_PROFILES so `docker compose up` starts Keycloak.
  if ($Auth -eq 'local') {
    $authEnvBlock = "AUTH_ADAPTER=local"
  } else {
    $authEnvBlock = @"
AUTH_ADAPTER=keycloak
COMPOSE_PROFILES=keycloak
OIDC_ISSUER_URL=$Origin/auth/realms/openldr
OIDC_INTERNAL_JWKS_URL=http://keycloak:8080/auth/realms/openldr/protocol/openid-connect/certs
OIDC_INTERNAL_ISSUER_URL=http://keycloak:8080/auth/realms/openldr
OIDC_WEB_CLIENT_ID=openldr-web
KC_HOSTNAME=$Origin/auth
KEYCLOAK_ADMIN=admin
KEYCLOAK_ADMIN_PASSWORD=$kc
KEYCLOAK_ADMIN_CLIENT_ID=openldr-admin
KEYCLOAK_ADMIN_CLIENT_SECRET=$kcAdminSecret
INITIAL_LAB_ADMIN_PASSWORD=$labAdminPw
"@
  }

  @"
OPENLDR_VERSION=$Version
SERVER_NAME=$ServerName
PUBLIC_ORIGIN=$Origin
GATEWAY_HTTP_PORT=$HttpPort
GATEWAY_HTTPS_PORT=$HttpsPort
COMPOSE_PROJECT_NAME=$projectName
TLS_MODE=self-signed
PORT=3000
NODE_ENV=production
# One reverse-proxy hop (the gateway) fronts the app: trust its X-Forwarded-For so req.ip and the
# auth.failed audit record the real client, not the gateway's container IP.
TRUST_PROXY=1
INTERNAL_DATABASE_URL=postgres://openldr:$pg@postgres:5432/openldr
$targetDbEnvBlock
POSTGRES_PASSWORD=$pg
S3_ENDPOINT=http://storage:3900
S3_REGION=us-east-1
S3_ACCESS_KEY_ID=$s3k
S3_SECRET_ACCESS_KEY=$s3s
S3_BUCKET=openldr
S3_FORCE_PATH_STYLE=true
GARAGE_RPC_SECRET=$garageRpc
GARAGE_ADMIN_TOKEN=$garageAdmin
$authEnvBlock
TLS_CERT_PATH=/etc/openldr/tls-cert.pem
TRUSTED_CA_FILE=/etc/openldr/trust/ca.pem
NODE_EXTRA_CA_CERTS=/etc/openldr/trust/ca.pem
SECRETS_ENCRYPTION_KEY=$secretsKey
MIGRATE_ON_START=true
SEED_ON_START=$seedOnStart
MARKETPLACE_REGISTRY_URL=https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr_ce-marketplace/main
"@ | Out-File -FilePath $envPath -Encoding ascii
  # Lock the secrets file down to the current user (drop inherited ACLs). Grant Modify
  # (M) rather than just (R,W) so the same user can later delete the install dir during
  # cleanup  -  (R,W) omits the Delete right and makes `Remove-Item` fail on .env.
  icacls $envPath /inheritance:r /grant:r "$($env:USERNAME):(M)" *> $null
  Write-Host "-> Wrote $envPath (generated secrets, compose project '$projectName')"
} else {
  Write-Host "-> Reusing existing $envPath"
  # The compose file downloaded above starts Keycloak only under the `keycloak` profile. An install
  # made before that has no COMPOSE_PROFILES line, so without this Keycloak would stop on the next
  # `docker compose up` and sign-in would break. Add the profile, keep any others, change nothing else.
  if ($Auth -ne 'local') {
    $envText = Get-Content $envPath -Raw
    $curProfiles = ''
    $hasLine = $envText -match '(?m)^COMPOSE_PROFILES=(.*?)\s*$'
    if ($hasLine) { $curProfiles = $Matches[1].Trim() }
    if (-not (($curProfiles -split ',' | ForEach-Object { $_.Trim() }) -contains 'keycloak')) {
      if ($hasLine) {
        $newProfiles = if ($curProfiles) { "$curProfiles,keycloak" } else { 'keycloak' }
        # Set-Content writes into the existing file, so the owner-only ACL set at install stays.
        Set-Content -Path $envPath -Value ($envText -replace '(?m)^COMPOSE_PROFILES=.*$', "COMPOSE_PROFILES=$newProfiles") -NoNewline -Encoding ascii
      } else {
        $lead = if ($envText -and -not $envText.EndsWith("`n")) { "`r`n" } else { '' }
        Add-Content -Path $envPath -Value "${lead}COMPOSE_PROFILES=keycloak" -Encoding ascii
      }
      Write-Host "-> Added the keycloak profile to COMPOSE_PROFILES in .env, so Keycloak keeps running"
    }
  }
  # An install made before the trust folder names the old single file. Move exactly that default
  # to the new path, so Settings > Network can manage the list. Any other value is the person's
  # own choice and stays: the page then shows the list as set outside OpenLDR. Only when the
  # folder above is ready: with the path moved and no copy, the api would start on an empty list
  # and stop trusting the central. The whole new text is built first and written in one step.
  # Read and written as UTF-8 with no byte order mark, so a value someone typed with letters
  # outside ASCII stays as it is. Matching keeps case, which PowerShell's default operators ignore.
  $envText = [System.IO.File]::ReadAllText($envPath)
  if ($trustReady -and ($envText -cmatch '(?m)^NODE_EXTRA_CA_CERTS=/etc/ssl/central-ca\.pem\r?$')) {
    $eol = if ($envText.Contains("`r`n")) { "`r`n" } else { "`n" }
    $envText = $envText -creplace '(?m)^NODE_EXTRA_CA_CERTS=/etc/ssl/central-ca\.pem(\r?)$', 'NODE_EXTRA_CA_CERTS=/etc/openldr/trust/ca.pem$1'
    if ($envText -and -not $envText.EndsWith("`n")) { $envText += $eol }
    if ($envText -cnotmatch '(?m)^TRUSTED_CA_FILE=') { $envText += "TRUSTED_CA_FILE=/etc/openldr/trust/ca.pem$eol" }
    # Never into the live file: a stop half way would leave it cut short, and it holds the
    # passwords. A new file beside it gets the same access rules first, then the text, and then
    # takes the old one's place in one step.
    $envTmp = "$envPath.tmp"
    New-Item -ItemType File -Path $envTmp -Force | Out-Null
    Set-Acl -Path $envTmp -AclObject (Get-Acl -Path $envPath)
    [System.IO.File]::WriteAllText($envTmp, $envText, (New-Object System.Text.UTF8Encoding($false)))
    [System.IO.File]::Replace($envTmp, $envPath, [NullString]::Value)
    Write-Host "-> Moved NODE_EXTRA_CA_CERTS in .env to config/trust/ca.pem, so Settings > Network manages the trusted certificates"
  }
}

$certDir = "$Dir/config/nginx/certs"
$cert = "$certDir/fullchain.pem"
$key = "$certDir/privkey.pem"
if (-not (Test-Path $cert)) {
  # Docker is a verified prereq (preflight above), so a cert can always be produced:
  # use local openssl when present, otherwise a throwaway alpine/openssl container  -
  # this keeps the install zero-prereq on a machine that only has Docker.
  # Both openssl and docker write progress to stderr, which becomes a terminating
  # NativeCommandError under $ErrorActionPreference='Stop'; relax it around the call and
  # decide success from whether both cert files actually appear.
  $certDirAbs = (Resolve-Path -LiteralPath $certDir).Path
  $subj = "/CN=$ServerName"
  # `host.docker.internal` is how a CONTAINER on this host reaches this stack — which is exactly
  # how an enrolled lab's api container talks to a central. Without it in the SAN list, lab->central
  # sync failed TLS hostname validation and surfaced as a bare `fetch failed`, indistinguishable
  # from "central is down". Harmless on a stack that never becomes a central.
  $san  = "subjectAltName=DNS:$ServerName,DNS:localhost,DNS:host.docker.internal,IP:127.0.0.1"
  $prevEAP = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    if (Get-Command openssl -ErrorAction SilentlyContinue) {
      Write-Host "-> Generating self-signed cert (openssl)"
      $certOutput = & openssl req -x509 -newkey rsa:2048 -nodes -days 825 `
        -keyout $key -out $cert -subj $subj -addext $san 2>&1
    } else {
      Write-Host "-> openssl not on PATH; generating cert via Docker (alpine/openssl)"
      $mount = $certDirAbs -replace '\\', '/'
      $certOutput = & docker run --rm -v "${mount}:/certs" ghcr.io/open-laboratory-data-repository/openssl:3.5.9@sha256:96cd55d081ce5d7a13090c4afa70b4f09403c9abcd4862bc8b64b4b3118594aa `
        req -x509 -newkey rsa:2048 -nodes -days 825 `
        -keyout /certs/privkey.pem -out /certs/fullchain.pem -subj $subj -addext $san 2>&1
    }
  } finally { $ErrorActionPreference = $prevEAP }
  if ((Test-Path $cert) -and (Test-Path $key)) {
    Write-Host "-> Generated self-signed cert"
  } else {
    Write-Host "! Could not generate a self-signed cert automatically:"
    $certOutput | ForEach-Object { Write-Host "    $_" }
    Write-Host "! Provide certs in $certDir/ (fullchain.pem + privkey.pem) and re-run,"
    Write-Host "  or install openssl / ensure Docker is running."
  }
}

# -Restore: the databases and stored files go back before the api first starts, so it migrates and
# runs on the restored data instead of seeding a new install. Runs in the install folder. Every
# argument Start-Process gets is free of spaces, because Windows PowerShell 5.1 joins them unquoted;
# SQL goes in through a file on stdin for that reason.
# A restore that stops after Postgres has started leaves containers, volumes and the unpacked backup.
# Say how to clear them; .restore stays, so a plain re-run refuses this folder.
function Fail-Restore([string]$m) {
  Write-Host "X $m" -ForegroundColor Red
  # The project saved before Push-Location: a relative $Dir no longer resolves from here.
  Write-Host "  The restore did not finish. In $Dir run:" -ForegroundColor Red
  Write-Host "    docker compose -p $restoreProject down -v" -ForegroundColor Red
  Write-Host "  Then empty the folder and run the restore again." -ForegroundColor Red
  exit 1
}

function Restore-Data([string[]]$cf) {
  $rdProject = [regex]::Match([System.IO.File]::ReadAllText((Join-Path (Get-Location).Path '.env')), '(?m)^COMPOSE_PROJECT_NAME=([^\r\n]*)').Groups[1].Value
  if (-not $rdProject -or $rdProject -cne $env:COMPOSE_PROJECT_NAME) { Die "the restore's Compose project name is not set. Nothing was changed." }
  $env:COMPOSE_PROJECT_NAME = $rdProject
  $project = $rdProject
  $vols = & docker volume ls -q --filter "name=^${project}_pgdata$" 2>$null
  if ($LASTEXITCODE -ne 0) { Die "could not list the Docker volumes, so the restore cannot check for an existing database. Nothing was changed." }
  if ($vols) { Die "Docker already has a database volume ${project}_pgdata. Remove it, then empty this folder and run the restore again. Or restore into another folder." }
  $restoreAgain = "The restore did not finish. In $Dir run:`n    docker compose -p $rdProject down -v`n  Then empty the folder and run the restore again."
  Write-Host "-> Restoring the databases"
  Invoke-NativeProcessChecked "docker" (@("compose") + $cf + @("up", "-d", "postgres")) "could not start Postgres. $restoreAgain"
  # Over TCP: while the image runs its first-start scripts its server listens on the socket only.
  $ready = $false
  for ($i = 0; $i -lt 90; $i++) {
    & docker compose @cf exec -T postgres pg_isready -q -h 127.0.0.1 -U openldr *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 2
  }
  if (-not $ready) { Fail-Restore "Postgres did not start within 3 minutes" }
  $utf8 = New-Object System.Text.UTF8Encoding $false
  $psql = @("compose") + $cf + @("exec", "-T", "postgres", "psql", "-q", "-v", "ON_ERROR_STOP=1", "-U", "openldr", "-d", "postgres")
  # The openldr role is the server's own superuser and exists already; the ALTER ROLE after it gives
  # it the backup's password, which is the one in the restored .env.
  $globals = Join-Path $restoreTmp 'globals-restore.sql'
  $lines = [System.IO.File]::ReadAllLines((Join-Path $restoreSrc 'globals.sql')) | Where-Object { $_ -cne 'CREATE ROLE openldr;' }
  [System.IO.File]::WriteAllLines($globals, [string[]]$lines, $utf8)
  Invoke-NativeProcessChecked "docker" $psql "could not restore the database roles. $restoreAgain" -InputFile $globals
  foreach ($db in [System.IO.File]::ReadAllLines((Join-Path $restoreSrc 'databases.txt'))) {
    $db = $db.Trim()
    if (-not $db) { continue }
    if ($db -cnotmatch '^[a-z0-9_]+$') { Fail-Restore "databases.txt names a database OpenLDR does not use: $db" }
    $dump = Join-Path $restoreSrc "$db.dump"
    if (-not (Test-Path -LiteralPath $dump -PathType Leaf)) { Fail-Restore "the backup has no $db.dump" }
    $drop = Join-Path $restoreTmp "drop-$db.sql"
    [System.IO.File]::WriteAllText($drop, "DROP DATABASE IF EXISTS `"$db`";`n", $utf8)
    Invoke-NativeProcessChecked "docker" $psql "could not clear the $db database. $restoreAgain" -InputFile $drop
    Invoke-NativeProcessChecked "docker" (@("compose") + $cf + @("exec", "-T", "postgres", "pg_restore", "--exit-on-error", "--create", "-U", "openldr", "-d", "postgres")) "could not restore the $db database. $restoreAgain" -InputFile $dump
    Write-Host "  OK $db"
  }
  Write-Host "-> Restoring the stored files"
  Invoke-NativeProcessChecked "docker" (@("compose") + $cf + @("up", "-d", "storage")) "could not start storage. $restoreAgain"
  # The call operator, not Start-Process: the backup's folder path may hold spaces. No -u: Windows
  # does not enforce bind-mount ownership (see the wrapper's note).
  $prevEAP = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  try {
    & docker compose @cf run --rm --no-deps -T -v "${restoreSrc}:/restore:ro" api node /app/dist/restore-objects.js /restore
    $runExit = $LASTEXITCODE
  } finally { $ErrorActionPreference = $prevEAP }
  if ($runExit -ne 0) { Fail-Restore "could not restore the stored files (exit $runExit)" }
  # The unpacked backup holds the install's keys. The .tar it came from stays where it was.
  Remove-Item -LiteralPath $restoreTmp -Recurse -Force
  Write-Host "OK Restored backup $restoreTop"
}

# 4. Start
if ($NoStart) { Write-Host "OK Scaffolded $Dir (-NoStart). Run: cd $Dir; docker compose up -d"; exit 0 }
Push-Location $Dir
try {
  # Run compose via Invoke-NativeProcessChecked (Start-Process + redirected files) so Docker's
  # stderr progress never becomes a NativeCommandError record on a successful install. Output is
  # buffered until each step finishes, so print a heads-up first ($PWD is $Dir under Push-Location).
  $ComposeFiles = @("-f", "docker-compose.yml")
  if ($MssqlDemo) { $ComposeFiles += @("-f", "docker-compose.mssql.yml") }
  if ($MysqlDemo) { $ComposeFiles += @("-f", "docker-compose.mysql.yml") }
  # COMPOSE_PROFILES in .env already turns Keycloak on for a Keycloak install. The flag says it
  # again so this command does not depend on that line.
  if ($Auth -ne 'local') { $ComposeFiles += @("--profile", "keycloak") }
  if (-not $NoPull) {
    Write-Host "-> Pulling images (first run can take a few minutes)..."
    Invoke-NativeProcessChecked "docker" (@("compose") + $ComposeFiles + @("pull")) "docker compose pull failed (are the images published + public? see RELEASE.md)"
  }
  if ($restoreSrc) { Restore-Data $ComposeFiles }
  Write-Host "-> Starting the stack..."
  Invoke-NativeProcessChecked "docker" (@("compose") + $ComposeFiles + @("up", "-d")) "docker compose up failed"
} finally { Pop-Location }

# Readiness gate: poll the full user path over the local gateway until every service a first
# visit touches is serving, so we only hand over a URL that actually works. Uses curl.exe (NOT
# the PowerShell `curl`->Invoke-WebRequest alias) because Windows PowerShell 5.1 has no
# -SkipCertificateCheck; curl.exe -k accepts the self-signed cert. Probes loopback (127.0.0.1)
# so external DNS can't cause a false timeout. Non-fatal: on timeout we warn and leave the stack up.
$ReadyOk = $false
if ($ReadyTimeout -gt 0) {
  Write-Host ""
  Write-Host "-> Waiting for services to be ready (up to ${ReadyTimeout}s)..."
  $readyBase = "https://127.0.0.1:$HttpsPort"
  $checks = @(
    @{ Label = "gateway (TLS)";  Path = "/";                                                          Ok = $false },
    @{ Label = "studio";         Path = "/studio/";                                                    Ok = $false },
    @{ Label = "api";            Path = "/health";                                                     Ok = $false }
  )
  # Local sign-in runs no Keycloak, so there is no realm to wait for.
  if ($Auth -ne 'local') {
    $checks += @{ Label = "keycloak realm"; Path = "/auth/realms/openldr/.well-known/openid-configuration"; Ok = $false }
  }
  $deadline = (Get-Date).AddSeconds($ReadyTimeout)
  $prevEAP = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  try {
    while ($true) {
      foreach ($c in $checks) {
        if (-not $c.Ok) {
          # -s keeps curl silent even on connection-refused, so nothing hits PowerShell's
          # error stream (avoids a NativeCommandError under ErrorActionPreference).
          & curl.exe -f -s -k -o NUL "$readyBase$($c.Path)"
          if ($LASTEXITCODE -eq 0) { $c.Ok = $true; Write-Host "   OK $($c.Label)" }
        }
      }
      if (-not ($checks | Where-Object { -not $_.Ok })) { $ReadyOk = $true; break }
      if ((Get-Date) -ge $deadline) { break }
      $remain = ($checks | Where-Object { -not $_.Ok } | ForEach-Object { $_.Label }) -join ", "
      Write-Host "   ... waiting for: $remain"
      Start-Sleep -Seconds 3
    }
  } finally { $ErrorActionPreference = $prevEAP }
  if (-not $ReadyOk) {
    Write-Host ""
    foreach ($c in ($checks | Where-Object { -not $_.Ok })) { Write-Host "   ! $($c.Label) still starting" }
    $logsOf = if ($Auth -eq 'local') { 'api' } else { 'keycloak' }
    Write-Host "   Give it another minute, or inspect: docker compose logs -f $logsOf"
  }
}
Write-Host ""
if ($ReadyOk) { Write-Host "OK OpenLDR is ready. Open $Origin" }
else { Write-Host "OK OpenLDR is starting. Open $Origin" }
if ($Auth -eq 'local') {
  # The first administrator is made in Studio with a setup code. Ask the api container for one with
  # the same docker command openldr.ps1 runs (calling the .ps1 itself can be blocked by execution
  # policy). --json, so the code can be picked out even if a log line lands in the same output.
  $setupOut = ''
  $prevEAP = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  Push-Location $Dir
  try {
    $setupOut = (& docker compose exec -T -w / api node /app/cli/dist/index.js auth setup-code --json 2>&1 | Out-String)
  } catch {
    $setupOut = "$_"
  } finally { Pop-Location; $ErrorActionPreference = $prevEAP }
  if ($setupOut -match '"setupCode":\s*"([^"]+)"') {
    Write-Host "   Setup code: $($Matches[1]), valid for 30 minutes"
    Write-Host "   Open $Origin/studio/ and enter it on the Create the administrator page."
    Write-Host "   For a new code, run: .\openldr.ps1 auth setup-code"
  } elseif ($setupOut -match 'an administrator already exists') {
    Write-Host "   An administrator already exists. Sign in at $Origin/studio/"
  } else {
    Write-Host "   Could not get a setup code yet. Once the api is up, run: .\openldr.ps1 auth setup-code"
    # One line of the reason, no more. It is the last thing the command printed.
    $setupReason = ($setupOut -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 1)
    if ($setupReason) { Write-Host "   Reason: $($setupReason.Trim())" }
  }
} else {
  $kcLine = (Select-String -Path $envPath -Pattern '^KEYCLOAK_ADMIN_PASSWORD=').Line
  if ($kcLine) { Write-Host "   Keycloak admin password: $($kcLine -replace '^KEYCLOAK_ADMIN_PASSWORD=','')" }
  $labLine = (Select-String -Path $envPath -Pattern '^INITIAL_LAB_ADMIN_PASSWORD=').Line
  if ($labLine) { Write-Host "   App sign-in: labadmin / $($labLine -replace '^INITIAL_LAB_ADMIN_PASSWORD=','')  (change it on first login)" }
}
if ($MssqlDemo) {
  $mssqlLine = (Select-String -Path $envPath -Pattern '^MSSQL_PASSWORD=').Line
  if ($mssqlLine) { Write-Host "   MSSQL (demo) SA password: $($mssqlLine -replace '^MSSQL_PASSWORD=','')" }
  Write-Host "   ! The demo SQL Server container is for evaluation only -- not licensed for production."
}
if ($MysqlDemo) {
  $mysqlLine = (Select-String -Path $envPath -Pattern '^MYSQL_PASSWORD=').Line
  if ($mysqlLine) { Write-Host "   MySQL (demo) root password: $($mysqlLine -replace '^MYSQL_PASSWORD=','')" }
}
if ($HttpPort -ne 80 -or $HttpsPort -ne 443) { Write-Host "   Gateway ports: HTTP $HttpPort / HTTPS $HttpsPort" }
if ($Auth -ne 'local') {
  Write-Host "   Distributed Sync: identity-admin client provisioned (unique secret in .env) -- site enrollment is ready."
}
Write-Host ""
Write-Host "   For a public domain, install with: -ServerName your.domain.com"
Write-Host "   For non-default ports, install with: -HttpPort 8080 -HttpsPort 8443"
Write-Host "   For trusted TLS, drop fullchain.pem + privkey.pem into config/nginx/certs/"
Write-Host "   (the generated cert is self-signed) and re-run: docker compose up -d"
