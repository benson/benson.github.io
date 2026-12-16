# Installs the hidden launchers into %LOCALAPPDATA%\HomeCamera, points the
# Startup shortcut at start-hidden.vbs, adds Start menu shortcuts, then
# restarts the helper without a window. Run from this folder.
$ErrorActionPreference = 'Stop'
$hc = Join-Path $env:LOCALAPPDATA 'HomeCamera'
foreach ($f in 'start-hidden.vbs','stop.vbs','keys.vbs') { Copy-Item (Join-Path $PSScriptRoot $f) $hc -Force }

$startup = [Environment]::GetFolderPath('Startup')
$link = Join-Path $startup 'Home Camera.lnk'
$backup = Join-Path $env:TEMP 'kiyo-fov\helper-backup-20261216'
New-Item -ItemType Directory -Force $backup | Out-Null
if (Test-Path $link) { Copy-Item $link $backup -Force }

$sh = New-Object -ComObject WScript.Shell
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
function New-HelperLink($path, $script, $desc) {
  $l = $sh.CreateShortcut($path)
  $l.TargetPath = $wscript
  $l.Arguments = '"' + (Join-Path $hc $script) + '"'
  $l.WorkingDirectory = $hc
  $l.Description = $desc
  $l.Save()
}
New-HelperLink $link 'start-hidden.vbs' 'Start the Home camera helper with no window'
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Home camera'
New-Item -ItemType Directory -Force $menu | Out-Null
New-HelperLink (Join-Path $menu 'Home camera - start.lnk') 'start-hidden.vbs' 'Start the Home camera helper with no window'
New-HelperLink (Join-Path $menu 'Home camera - stop.lnk') 'stop.vbs' 'Stop the Home camera helper'
New-HelperLink (Join-Path $menu 'Home camera - key and QR.lnk') 'keys.vbs' 'Show the viewing key and iPhone pairing QR'

Start-Process $wscript -ArgumentList '//nologo', ('"' + (Join-Path $hc 'stop.vbs') + '"') -Wait
Start-Sleep -Seconds 2
Start-Process $wscript -ArgumentList '//nologo', ('"' + (Join-Path $hc 'start-hidden.vbs') + '"')
Start-Sleep -Seconds 8
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object CommandLine -like '*HomeCamera\host.mjs*' | Select-Object ProcessId, ParentProcessId, CommandLine | Format-List
Get-Content (Join-Path $hc 'host.log') -Tail 5
