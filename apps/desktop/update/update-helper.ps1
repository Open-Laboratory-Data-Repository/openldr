# OpenLDR update helper (central management slice 4), Windows.
#
# The same steps as update-helper.sh, which says what each one is for:
#   1. wait for the app that started this script to exit;
#   2. move <install> to <install>.old and <install>.new to <install>;
#   3. start the new version, detached;
#   4. wait for <data>\update\started-<attempt>, written by the new server once it listens;
#   5. if it does not appear in time: stop the new version, put the old folder (and the copy of the
#      database, when given) back, write update\result.json, and start the old version.
#
# Windows cannot rename a folder that holds a running program. That is why this runs from a copy in
# <data>\update\helper\, after the app has exited.
#
#   update-helper.ps1 -Install <dir> -Data <dir> -WaitPid <pid> -Version <v> -From <v> -Attempt <uuid>
#                     -MarkerRel <path> -Start <command> [-StartArg <a>,<b>] [-PgBackup <dir>]
#                     [-AppOnly] [-Timeout <seconds>]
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
  [string[]]$StartArg = @(),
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

# A result the boot step reads (packages/bootstrap/src/update-files.ts).
function Write-Result([string]$Outcome, [string]$Message) {
  $body = [ordered]@{ attempt = $Attempt; version = $Version; from = $From; outcome = $Outcome; error = $Message; at = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') } | ConvertTo-Json
  $tmp = "$Result.$PID.tmp"
  Set-Content -LiteralPath $tmp -Value $body -Encoding UTF8
  Move-Item -LiteralPath $tmp -Destination $Result -Force
  Write-Log "result ${Outcome}: $Message"
}

function Start-Detached {
  $p = if ($StartArg.Count -gt 0) { Start-Process -FilePath $Start -ArgumentList $StartArg -PassThru -WindowStyle Hidden } else { Start-Process -FilePath $Start -PassThru -WindowStyle Hidden }
  return $p
}

Restore-Old

# 1. The app that started this script must be gone before its folder moves.
try {
  Wait-Process -Id $WaitPid -Timeout 60 -ErrorAction Stop
} catch [System.TimeoutException] {
  Write-Result 'failed' "OpenLDR $From did not exit, so the update to $Version did not start."
  exit 1
} catch {
  # Already gone.
}
if (Get-Process -Id $WaitPid -ErrorAction SilentlyContinue) {
  Write-Result 'failed' "OpenLDR $From did not exit, so the update to $Version did not start."
  exit 1
}

# 2. The swap. An older .old goes only when the install is there and its marker names $From.
if (-not (Test-Path -LiteralPath $New -PathType Container)) { Write-Result 'failed' 'The new version was not found beside the install, so nothing changed.'; exit 1 }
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

# 3. Start the new version.
$proc = Start-Detached
Write-Log "started the new version, pid $($proc.Id)"

# 4. Wait for the new server to say it listens.
for ($i = 0; $i -lt $Timeout; $i++) {
  if (Test-Path -LiteralPath $Started) { Write-Log 'the new version started'; exit 0 }
  Start-Sleep -Seconds 1
}

# 5. It did not start in time. Stop exactly what was started, and confirm it is gone.
Write-Log "no started file after $Timeout seconds: rolling back"
$stopCmd = Join-Path $Install 'openldr-standalone.cmd'
if (-not $AppOnly -and (Test-Path -LiteralPath $stopCmd)) { & $stopCmd stop --data-dir $Data | Out-Null }
if (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue) {
  Stop-Process -Id $proc.Id -ErrorAction SilentlyContinue
  for ($i = 0; $i -lt 15 -and (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Seconds 1 }
  if (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1 }
}
if (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue) { Write-Log "the new version (pid $($proc.Id)) would not stop"; exit 1 }

if (Test-Path -LiteralPath $Failed) { Remove-Item -LiteralPath $Failed -Recurse -Force }
Move-Item -LiteralPath $Install -Destination $Failed
Move-Item -LiteralPath $Old -Destination $Install
if ($PgBackup -ne '' -and (Test-Path -LiteralPath $PgBackup -PathType Container)) {
  $pg = Join-Path $Data 'postgres'
  $pgFailed = Join-Path $Data 'postgres.failed'
  if (Test-Path -LiteralPath $pgFailed) { Remove-Item -LiteralPath $pgFailed -Recurse -Force }
  if (Test-Path -LiteralPath $pg) { Move-Item -LiteralPath $pg -Destination $pgFailed }
  Copy-Item -LiteralPath $PgBackup -Destination $pg -Recurse
  Write-Log 'put the copy of the database back'
}
Write-Result 'rolled_back' "OpenLDR $Version did not start within $Timeout seconds, so $From was put back."
$oldProc = Start-Detached
Write-Log "started $From again, pid $($oldProc.Id)"
exit 0
