# OpenLDR update helper (central management slice 4), Windows.
#
# The same steps as update-helper.sh, which says what each one is for:
#   1. wait for the app that started this script to exit;
#   2. move <install> to <install>.old and <install>.new to <install>;
#   3. start the new version, detached;
#   4. wait for <data>\update\started-<attempt>, written by the new server once it listens;
#   5. if it does not appear in time, or the new version cannot even be started: stop it, put the
#      old folder and the copy of the database back, write update\result.json, and start the old
#      version. When the copy of the database cannot be put back, nothing is started.
#
# Windows cannot rename a folder that holds a running program. That is why this runs from a copy in
# <data>\update\helper\, after the app has exited.
#
#   update-helper.ps1 -Install <dir> -Data <dir> -WaitPid <pid> -Version <v> -From <v> -Attempt <uuid>
#                     -MarkerRel <path> -Start <command> [-StartArgsFile <json>] [-Stop <command>]
#                     [-PgBackup <dir>] [-AppOnly] [-Timeout <seconds>]
#   update-helper.ps1 -Recover -Install <dir>
#
# Not proven: nothing in this repository runs PowerShell. Waits for the operator, on Windows.
param(
  [string]$Install = '',
  [string]$Data = '',
  [int]$WaitPid = 0,
  [string]$Version = '',
  [string]$From = '',
  [string]$Attempt = '',
  [string]$MarkerRel = '',
  [string]$Start = '',
  [string]$StartArgsFile = '',
  [string]$Stop = '',
  [string]$PgBackup = '',
  [switch]$AppOnly,
  [switch]$Recover,
  [int]$Timeout = 180
)
$ErrorActionPreference = 'Stop'

if ($Install -eq '' -or $Install -match '^[A-Za-z]:\\?$' -or $Install -eq '\') { Write-Error 'update-helper: -Install is missing or is a drive root'; exit 1 }
$Install = $Install.TrimEnd('\', '/')
$Old = "$Install.old"; $New = "$Install.new"; $Failed = "$Install.failed"
$Log = $null

function Write-Log([string]$Line) {
  if ($Log) { Add-Content -LiteralPath $Log -Value ("{0} {1}" -f (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'), $Line) -ErrorAction SilentlyContinue }
}

# A power cut during the swap leaves .old and no install. Put it back before anything else.
function Restore-Old {
  if (-not (Test-Path -LiteralPath $Install) -and (Test-Path -LiteralPath $Old -PathType Container)) {
    Move-Item -LiteralPath $Old -Destination $Install
    Write-Output "update-helper: put $Old back as $Install"
  }
}

if ($Recover) { Restore-Old; exit 0 }

foreach ($n in 'Data', 'Version', 'From', 'Attempt', 'MarkerRel', 'Start') {
  if ((Get-Variable -Name $n -ValueOnly) -eq '') { Write-Error "update-helper: -$n is missing"; exit 1 }
}
if ($WaitPid -le 0) { Write-Error 'update-helper: -WaitPid is missing'; exit 1 }
foreach ($inside in $Install, $Old, $New) {
  if ($Data -eq $inside -or $Data.StartsWith("$inside\")) { Write-Error 'update-helper: the data folder is inside the install folder'; exit 1 }
}
New-Item -ItemType Directory -Force -Path (Join-Path $Data 'update') | Out-Null
$Log = Join-Path $Data 'update\helper.log'
Write-Log "update $From -> $Version, attempt $Attempt"
$Started = Join-Path $Data "update\started-$Attempt"
$Result = Join-Path $Data 'update\result.json'

# A result the boot step reads (packages/bootstrap/src/update-files.ts). ConvertTo-Json escapes paths.
function Write-Result([string]$Outcome, [string]$Message) {
  $body = [ordered]@{ attempt = $Attempt; version = $Version; from = $From; outcome = $Outcome; error = $Message; at = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') } | ConvertTo-Json
  $tmp = "$Result.$PID.tmp"
  # UTF-8 with no byte order mark: Windows PowerShell 5.1's -Encoding UTF8 would add one.
  [System.IO.File]::WriteAllText($tmp, $body, (New-Object System.Text.UTF8Encoding $false))
  Move-Item -LiteralPath $tmp -Destination $Result -Force
  Write-Log "result ${Outcome}: $Message"
}

# One argument as the Windows command line reads it back: quoted when it holds a space, a tab or a
# quote, with a quote escaped and the backslashes before it (or before the closing quote) doubled.
function ConvertTo-WindowsArgument([string]$Arg) {
  if ($Arg -ne '' -and $Arg -notmatch '[\s"]') { return $Arg }
  $out = '"'
  $slashes = 0
  foreach ($c in $Arg.ToCharArray()) {
    if ($c -eq '\') { $slashes++; continue }
    if ($c -eq '"') { $out += ('\' * ($slashes * 2 + 1)) + '"' } else { $out += ('\' * $slashes) + $c }
    $slashes = 0
  }
  return $out + ('\' * ($slashes * 2)) + '"'
}

# The start arguments come from a JSON array written by the app (Codex #731): a parameter would split
# or merge them, and a data folder path may hold spaces.
$StartArgs = @()
# Read as UTF-8 explicitly: with no byte order mark, Windows PowerShell 5.1 would read the system code
# page and change a path such as C:\Données du labo (Codex #733).
if ($StartArgsFile -ne '') { $StartArgs = @([System.IO.File]::ReadAllText($StartArgsFile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json) }

function Start-Detached {
  if ($StartArgs.Count -gt 0) {
    $line = ($StartArgs | ForEach-Object { ConvertTo-WindowsArgument ([string]$_) }) -join ' '
    return Start-Process -FilePath $Start -ArgumentList $line -PassThru -WindowStyle Hidden
  }
  return Start-Process -FilePath $Start -PassThru -WindowStyle Hidden
}

# Stops what was started, puts the old folder and the database back, and starts the old version.
# The old program never starts on a database the new one may have changed.
function Invoke-Rollback([string]$Why, $Proc) {
  Write-Log "rolling back: $Why"
  if (-not $AppOnly -and $Stop -ne '' -and (Test-Path -LiteralPath $Stop)) { & $Stop stop --data-dir $Data | Out-Null }
  if ($Proc -and (Get-Process -Id $Proc.Id -ErrorAction SilentlyContinue)) {
    Stop-Process -Id $Proc.Id -ErrorAction SilentlyContinue
    for ($i = 0; $i -lt 15 -and (Get-Process -Id $Proc.Id -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Seconds 1 }
    if (Get-Process -Id $Proc.Id -ErrorAction SilentlyContinue) { Stop-Process -Id $Proc.Id -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1 }
    if (Get-Process -Id $Proc.Id -ErrorAction SilentlyContinue) {
      Write-Result 'failed' "OpenLDR $Version did not start and would not stop (pid $($Proc.Id)), so $From was not put back."
      exit 1
    }
  }
  if (Test-Path -LiteralPath $Failed) { Remove-Item -LiteralPath $Failed -Recurse -Force }
  Move-Item -LiteralPath $Install -Destination $Failed
  Move-Item -LiteralPath $Old -Destination $Install
  if ($PgBackup -ne '') {
    $restoreFailed = "OpenLDR $Version did not start, and the copy of the database was not found or could not be put back, so OpenLDR was left stopped. Put the database copy back by hand before you start $From."
    if (-not (Test-Path -LiteralPath $PgBackup -PathType Container)) { Write-Result 'failed' $restoreFailed; exit 1 }
    try {
      $pg = Join-Path $Data 'postgres'
      $pgFailed = Join-Path $Data 'postgres.failed'
      if (Test-Path -LiteralPath $pgFailed) { Remove-Item -LiteralPath $pgFailed -Recurse -Force }
      if (Test-Path -LiteralPath $pg) { Move-Item -LiteralPath $pg -Destination $pgFailed }
      Copy-Item -LiteralPath $PgBackup -Destination $pg -Recurse
    } catch {
      Write-Result 'failed' $restoreFailed
      exit 1
    }
    Write-Log 'put the copy of the database back'
  }
  Write-Result 'rolled_back' $Why
  $oldProc = Start-Detached
  Write-Log "started $From again, pid $($oldProc.Id)"
  exit 0
}

Restore-Old

# 1. The app that started this script must be gone before its folder moves.
try {
  Wait-Process -Id $WaitPid -Timeout 60 -ErrorAction Stop
} catch {
  # Gone already, or still running after 60 seconds: checked just below.
}
if (Get-Process -Id $WaitPid -ErrorAction SilentlyContinue) {
  Write-Result 'failed' "OpenLDR $From did not exit, so the update to $Version did not start."
  exit 1
}

# 2. Before the swap: everything a rollback would need must be there.
if (-not (Test-Path -LiteralPath $New -PathType Container)) { Write-Result 'failed' 'The new version was not found beside the install, so nothing changed.'; exit 1 }
if ($PgBackup -ne '' -and -not (Test-Path -LiteralPath $PgBackup -PathType Container)) {
  Write-Result 'failed' 'The copy of the database was not found, so the update did not start.'
  exit 1
}
# An older .old goes only when the install is there and its marker names $From.
if (Test-Path -LiteralPath $Old) {
  $marker = Join-Path $Install $MarkerRel
  $ok = $false
  if (Test-Path -LiteralPath $marker) { $ok = ((Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json).version -eq $From) }
  if (-not $ok) { Write-Result 'failed' "$Old is there and $Install is not $From, so nothing changed."; exit 1 }
  Remove-Item -LiteralPath $Old -Recurse -Force
}
try { Move-Item -LiteralPath $Install -Destination $Old } catch { Write-Result 'failed' "Could not move $Install aside, so nothing changed."; exit 1 }
try { Move-Item -LiteralPath $New -Destination $Install } catch {
  Move-Item -LiteralPath $Old -Destination $Install
  Write-Result 'failed' 'Could not move the new version into place, so nothing changed.'
  exit 1
}
Write-Log "swapped: $Install is $Version, $Old is $From"

# 3. Start the new version. A start that fails at once goes through the same rollback.
try {
  $proc = Start-Detached
} catch {
  Invoke-Rollback "OpenLDR $Version could not be started, so $From was put back." $null
}
Write-Log "started the new version, pid $($proc.Id)"

# 4. Wait for the new server to say it listens. Looked at once more after the last sleep.
for ($i = 0; $i -lt $Timeout; $i++) {
  if (Test-Path -LiteralPath $Started) { Write-Log 'the new version started'; exit 0 }
  Start-Sleep -Seconds 1
}
if (Test-Path -LiteralPath $Started) { Write-Log 'the new version started'; exit 0 }

# 5. It did not start in time.
Invoke-Rollback "OpenLDR $Version did not start within $Timeout seconds, so $From was put back." $proc
