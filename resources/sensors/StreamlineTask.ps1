<#
  Registers (or removes) the scheduled task that starts Streamline's sensor
  helper as administrator without a UAC prompt. Run by the installer, which is
  already elevated:

    StreamlineTask.ps1 -Register     create or update \Streamline\Sensor helper
    StreamlineTask.ps1 -Unregister   stop and delete it

  The task has no trigger: Streamline starts it on demand (schtasks /Run) when
  monitoring is on. It runs "with highest privileges" as the signed-in user,
  hidden (conhost --headless, so no console or Terminal window opens), and only
  ever runs StreamlineSensors.ps1 from this install folder. The helper then
  checks that the app on the other end of its pipe is this install's
  Streamline.exe before accepting any command.
#>
param(
  [switch]$Register,
  [switch]$Unregister
)

$ErrorActionPreference = 'Stop'
$folderName = 'Streamline'
$taskName = 'Sensor helper'

$service = New-Object -ComObject 'Schedule.Service'
$service.Connect()
$root = $service.GetFolder('\')

function Get-TaskFolder([bool]$create) {
  try { return $service.GetFolder("\$folderName") } catch { }
  if ($create) { return $root.CreateFolder($folderName) }
  return $null
}

if ($Unregister) {
  $folder = Get-TaskFolder $false
  if ($folder) {
    try { $folder.GetTask($taskName).Stop(0) } catch { }
    try { $folder.DeleteTask($taskName, 0) } catch { }
    try { $root.DeleteFolder($folderName, 0) } catch { }
  }
  Write-Output 'Sensor helper task removed'
  exit 0
}

if (-not $Register) { throw 'Pass -Register or -Unregister' }

# The task belongs to whoever is signed in at the console, which is the person
# installing, even if the installer was elevated with another account.
$userName = $null
try { $userName = (Get-CimInstance Win32_ComputerSystem).UserName } catch { }
if (-not $userName) { $userName = [Security.Principal.WindowsIdentity]::GetCurrent().Name }
$sid = (New-Object Security.Principal.NTAccount($userName)).Translate([Security.Principal.SecurityIdentifier]).Value

$script = Join-Path $PSScriptRoot 'StreamlineSensors.ps1'
if (-not (Test-Path $script)) { throw "Missing $script" }
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
$arguments = "--headless `"$powershell`" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -FromTask"
$esc = { param($text) [Security.SecurityElement]::Escape($text) }

$xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Author>Streamline</Author>
    <Description>Starts Streamline's sensor and fan helper as administrator without a UAC prompt. Streamline runs it on demand; removed when Streamline is uninstalled.</Description>
  </RegistrationInfo>
  <Principals>
    <Principal id="Author">
      <UserId>$sid</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>HighestAvailable</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>Parallel</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>false</StartWhenAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>5</Priority>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>$(& $esc $conhost)</Command>
      <Arguments>$(& $esc $arguments)</Arguments>
    </Exec>
  </Actions>
</Task>
"@

# Administrators and SYSTEM manage the task; the user may only read and run it.
$sddl = "D:P(A;;FA;;;BA)(A;;FA;;;SY)(A;;GRGX;;;$sid)"
$folder = Get-TaskFolder $true
# 6 = TASK_CREATE_OR_UPDATE, 3 = TASK_LOGON_INTERACTIVE_TOKEN
[void]$folder.RegisterTask($taskName, $xml, 6, $userName, $null, 3, $sddl)
Write-Output "Sensor helper task registered for $userName"
