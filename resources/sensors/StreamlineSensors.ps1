<#
  Streamline sensor helper.

  Reads temperatures, fan speeds and other sensors through LibreHardwareMonitorLib
  and sets fan duty on request. It runs elevated (the PawnIO driver that
  LibreHardwareMonitor uses for the Super I/O chip only opens for
  administrators) and talks to the Streamline tray app over a named pipe,
  one JSON object per line:

    helper -> app   {"type":"hello","token":...,"elevated":...,"driverInstalled":...}
    app -> helper   {"id":1,"cmd":"read"}
                    {"id":2,"cmd":"set","control":"/lpc/nct6799d/0/control/1","value":55}
                    {"id":3,"cmd":"default","control":"/lpc/nct6799d/0/control/1"}
                    {"id":4,"cmd":"chipCurveRead","control":"/lpc/nct6701d/0/control/0"}
                    {"id":5,"cmd":"chipCurveWrite","control":"/lpc/nct6701d/0/control/0","points":[{"temp":0,"duty":127},...]}
                    {"id":6,"cmd":"ramScan"}
                    {"id":7,"cmd":"ramWrite","key":"0:88","buffer":1,"bytes":[16,0,1,...]}
    helper -> app   {"id":1,"ok":true,"hardware":[...]}  or  {"id":1,"ok":false,"error":"..."}

  When the pipe closes for any reason (Streamline quit, crashed or was killed)
  every fan this helper touched is handed back to the BIOS before exiting, so
  fans never stay stuck at a software speed.
#>
param(
  [string]$LibDir,
  [string]$Pipe,
  [string]$Token,
  # Started by the installer's scheduled task (see StreamlineTask.ps1), which
  # runs it elevated without a UAC prompt. The pipe and token then come from a
  # launch file the app just wrote, and only Streamline.exe from this install
  # may be on the other end of the pipe.
  [switch]$FromTask
)

$ErrorActionPreference = 'Stop'

# A short diagnostic log, because the app only sees "pipe closed" when this helper dies.
$logFile = Join-Path $env:TEMP 'streamline-sensor-helper.log'
function Write-HelperLog([string]$text) {
  try {
    if ((Test-Path $logFile) -and (Get-Item $logFile).Length -gt 262144) { Remove-Item $logFile -Force }
    Add-Content -Path $logFile -Value ("{0} [{1}] {2}" -f (Get-Date).ToUniversalTime().ToString('o'), $PID, $text) -Encoding UTF8
  } catch { }
}
Write-HelperLog 'helper starting'
trap { Write-HelperLog ("unhandled: " + ($_ | Out-String)); break }

# The NuGet builds reference slightly different versions of System.Memory and
# friends. Resolve any of them by simple name from our folder, as a binding
# redirect would. Compiled C# so the handler works on any thread.
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Reflection;
public static class StreamlineResolver {
  private static string dir;
  public static void Install(string libDir) {
    dir = libDir;
    AppDomain.CurrentDomain.AssemblyResolve += OnResolve;
  }
  private static Assembly OnResolve(object sender, ResolveEventArgs args) {
    string file = Path.Combine(dir, new AssemblyName(args.Name).Name + ".dll");
    return File.Exists(file) ? Assembly.LoadFrom(file) : null;
  }
}
'@
if ($FromTask) {
  # Nothing in the launch file is a path or code: the task runs as administrator,
  # so everything it loads must come from the (admin-only) install folder.
  $launchFile = Join-Path $env:APPDATA 'Streamline\sensor-launch.json'
  if (-not (Test-Path $launchFile)) { Write-HelperLog 'task start without a launch file'; exit 1 }
  $launch = Get-Content -Raw -Path $launchFile | ConvertFrom-Json
  Remove-Item $launchFile -Force -ErrorAction SilentlyContinue
  $Pipe = [string]$launch.pipe
  $Token = [string]$launch.token
  $age = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [long]$launch.at
  if ($Pipe -notmatch '^streamline-sensors-[0-9a-f]{24}$' -or $Token -notmatch '^[0-9a-f]{48}$' -or $age -lt -5000 -or $age -gt 60000) {
    Write-HelperLog 'launch file rejected'
    exit 1
  }
  $installDir = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
  $LibDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'lhm'
  $expectedServer = [System.IO.Path]::GetFullPath((Join-Path $installDir 'Streamline.exe'))
}
if (-not $LibDir -or -not $Pipe -or -not $Token) { throw 'LibDir, Pipe and Token are required' }

[StreamlineResolver]::Install($LibDir)
$lhmAssembly = [System.Reflection.Assembly]::LoadFrom((Join-Path $LibDir 'LibreHardwareMonitorLib.dll'))

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$elevated = ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$driverInstalled = Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\PawnIO'

$utf8 = New-Object System.Text.UTF8Encoding($false)
$stream = New-Object System.IO.Pipes.NamedPipeClientStream('.', $Pipe, [System.IO.Pipes.PipeDirection]::InOut)
$stream.Connect(10000)

if ($FromTask) {
  # Anyone signed in as this user can start the task, so make sure the pipe
  # belongs to the installed Streamline before taking any commands from it.
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class StreamlinePipeOwner {
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool GetNamedPipeServerProcessId(IntPtr pipe, out uint processId);
}
'@
  $serverPid = [uint32]0
  $serverPath = $null
  if ([StreamlinePipeOwner]::GetNamedPipeServerProcessId($stream.SafePipeHandle.DangerousGetHandle(), [ref]$serverPid)) {
    try { $serverPath = (Get-Process -Id ([int]$serverPid)).Path } catch { }
  }
  if (-not $serverPath -or -not [string]::Equals([System.IO.Path]::GetFullPath($serverPath), $expectedServer, [StringComparison]::OrdinalIgnoreCase)) {
    Write-HelperLog "pipe server is not $expectedServer ($serverPath); exiting"
    $stream.Dispose()
    exit 1
  }
}
$reader = New-Object System.IO.StreamReader($stream, $utf8)
$writer = New-Object System.IO.StreamWriter($stream, $utf8)
$writer.AutoFlush = $true

function Send($object) {
  $writer.WriteLine(($object | ConvertTo-Json -Compress -Depth 6))
}

# ConvertTo-Json writes NaN and Infinity as bare words, which isn't JSON.
function Num($value) {
  if ($null -eq $value) { return $null }
  $number = [double]$value
  if ([double]::IsNaN($number) -or [double]::IsInfinity($number)) { return $null }
  return [math]::Round($number, 2)
}

$computer = $null
$controls = @{}
$touched = @{}

# ---- NCT6701D chip curves ----------------------------------------------------
# On the ROG Strix B850-I the fan chip runs its own 10-point curve per header
# (SmartFan IV, register 0x02 = 0x40, with 0x1C bit 7 enabling the dual
# DC/PWM curve engine). Armoury Crate sets fans by rewriting those points;
# LibreHardwareMonitor's manual duty leaves the DC curve at zero and the fan
# stops. So for this chip Streamline writes the curve points, as ASUS does.
# Banks were read off this board; headers not listed here stay read-only.
# CPU_FAN (control/1, bank 0x02) is left out for now: on this PC it drives the AIO pump.
$chipBanks = @{
  '/lpc/nct6701d/0/control/0' = 0x01  # Chassis Fan
}
$chipTempRegs = @(0x11, 0x12, 0x13, 0x14, 0x80, 0x81, 0x82, 0x83, 0x84, 0x85)
$chipDutyRegs = @(0x17, 0x18, 0x19, 0x1A, 0x86, 0x87, 0x88, 0x89, 0x8A, 0x8B)
$chipModeReg = 0x02
$chipSmartFanIV = 0x40
$chipEngineReg = 0x1C
$chipEngineOn = 0x80

function Get-Nct([string]$controlId) {
  $bank = $chipBanks[$controlId]
  if ($null -eq $bank) { throw "Chip curves are not supported on $controlId" }
  $prefix = $controlId -replace '/control/\d+$', ''
  $hardware = $null
  foreach ($board in $computer.Hardware) {
    foreach ($sub in $board.SubHardware) { if ($sub.Identifier.ToString() -eq $prefix) { $hardware = $sub } }
  }
  if (-not $hardware) { throw "Fan chip $prefix not found" }
  $flags = [System.Reflection.BindingFlags]'NonPublic, Instance'
  $chip = $hardware.GetType().GetField('_superIO', $flags).GetValue($hardware)
  return @{
    bank = $bank
    chip = $chip
    read = $chip.GetType().GetMethod('ReadByte', $flags)
    write = $chip.GetType().GetMethod('WriteByte', $flags)
  }
}

function Read-Reg($nct, [int]$reg) { return [int]$nct.read.Invoke($nct.chip, @([uint16]($nct.bank * 256 + $reg))) }
function Write-Reg($nct, [int]$reg, [int]$value) { [void]$nct.write.Invoke($nct.chip, @([uint16]($nct.bank * 256 + $reg), [byte]$value)) }

# Hold the same locks LibreHardwareMonitor and Armoury Crate use for the chip.
# LHM's Mutexes class is internal, so reach its public static methods by
# reflection. ASUS's lock is an auto-reset event, not a mutex: waiting takes
# it and Set() hands it back.
$lhmMutexes = $lhmAssembly.GetType('LibreHardwareMonitor.Hardware.Mutexes', $true)
$staticFlags = [System.Reflection.BindingFlags]'Public, NonPublic, Static'
$waitIsaBus = $lhmMutexes.GetMethod('WaitIsaBus', $staticFlags)
$releaseIsaBus = $lhmMutexes.GetMethod('ReleaseIsaBus', $staticFlags)

function Use-ChipLock([scriptblock]$body) {
  if (-not $waitIsaBus.Invoke($null, @([int]1000))) { throw 'The fan chip is busy' }
  $asus = $null
  $asusTaken = $false
  try {
    try {
      $asus = [System.Threading.EventWaitHandle]::OpenExisting('Global\ASUS_SIO_MUTEX')
      $asusTaken = $asus.WaitOne(1000)
      if (-not $asusTaken) { throw 'Armoury Crate is using the fan chip' }
    } catch [System.Threading.WaitHandleCannotBeOpenedException] {
      $asus = $null
    }
    return & $body
  } finally {
    if ($asus) {
      if ($asusTaken) { [void]$asus.Set() }
      $asus.Dispose()
    }
    [void]$releaseIsaBus.Invoke($null, $null)
  }
}

function Read-ChipCurve($nct) {
  $points = for ($i = 0; $i -lt 10; $i++) { @{ temp = (Read-Reg $nct $chipTempRegs[$i]); duty = (Read-Reg $nct $chipDutyRegs[$i]) } }
  return @{ mode = (Read-Reg $nct $chipModeReg); engine = (Read-Reg $nct $chipEngineReg); points = @($points) }
}

# ---- Corsair RGB memory -------------------------------------------------------
# Corsair's RGB DIMMs (Vengeance RGB, Dominator) carry a small lighting
# controller on the memory SMBus, next to the SPD chip. LibreHardwareMonitor
# already opens that bus through PawnIO to read DIMM temperatures
# (RAMSPDToolkit), so the same bus objects are reused here; they take the
# system-wide SMBus lock that other monitoring tools use.
#
# Safety: the SPD chips (0x50-0x57) and the DDR5 PMICs (0x48-0x4F) are never
# addressed. Only the addresses Corsair's controllers answer on are probed,
# with reads, and an address is written to only after it has answered with
# Corsair's signature and a device-info block carrying Corsair's vendor id and
# a valid checksum. Every write re-checks the signature first, and a buffer is
# committed only when the controller's checksum matches what was sent.
$ramAddresses = @(0x58, 0x59, 0x5A, 0x5B, 0x5C, 0x5D, 0x5E, 0x5F, 0x18, 0x19, 0x1A, 0x1B, 0x1C, 0x1D, 0x1E, 0x1F)
$ramModules = @{}
$corsairVendor = 0x1B1C

function Get-Crc8([byte[]]$data) {
  # CRC-8, polynomial 0x07, initial value 0 (CRC-8/SMBUS).
  $crc = 0
  foreach ($byte in $data) {
    $crc = $crc -bxor $byte
    for ($bit = 0; $bit -lt 8; $bit++) {
      if ($crc -band 0x80) { $crc = (($crc -shl 1) -bxor 0x07) -band 0xFF } else { $crc = ($crc -shl 1) -band 0xFF }
    }
  }
  return $crc
}

function Get-SmBuses {
  $assembly = [AppDomain]::CurrentDomain.GetAssemblies() | Where-Object { $_.GetName().Name -eq 'RAMSPDToolkit-NDD' } | Select-Object -First 1
  if (-not $assembly) { return @() }
  $type = $assembly.GetType('RAMSPDToolkit.I2CSMBus.SMBusManager')
  if (-not $type) { return @() }
  return @($type::RegisteredSMBuses)
}

function Test-CorsairSignature($bus, [int]$address) {
  $a = $bus.i2c_smbus_read_byte_data([byte]$address, [byte]0x43)
  if ($a -lt 0 -or @(0x1A, 0x1B, 0x1C) -notcontains $a) { return $false }
  $b = $bus.i2c_smbus_read_byte_data([byte]$address, [byte]0x44)
  return @(0x01, 0x03, 0x04) -contains $b
}

function Read-CorsairInfo($bus, [int]$address) {
  # Select the device-info buffer, rewind it, then read 32 bytes and the controller's checksum of them.
  [void]$bus.i2c_smbus_write_byte_data([byte]$address, [byte]0x61, [byte]0)
  [void]$bus.i2c_smbus_write_byte_data([byte]$address, [byte]0x21, [byte]0)
  $info = New-Object byte[] 32
  for ($i = 0; $i -lt 32; $i++) {
    $value = $bus.i2c_smbus_read_byte_data([byte]$address, [byte]0x40)
    if ($value -lt 0) { return $null }
    $info[$i] = [byte]$value
  }
  $crc = $bus.i2c_smbus_read_byte_data([byte]$address, [byte]0x42)
  if ($crc -ne (Get-Crc8 $info)) { return $null }
  $vendor = $info[0] + 256 * $info[1]
  if ($vendor -ne $corsairVendor) { return $null }
  return @{
    pid = $info[2] + 256 * $info[3]
    firmware = '{0}.{1}.{2}' -f $info[9], $info[8], ($info[10] + 256 * $info[11])
    protocol = [int]$info[28]
  }
}

function Find-CorsairMemory {
  $script:ramModules = @{}
  $found = New-Object System.Collections.ArrayList
  $buses = Get-SmBuses
  for ($index = 0; $index -lt $buses.Count; $index++) {
    $bus = $buses[$index]
    foreach ($address in $ramAddresses) {
      # Leave the bus room for anything else using it between probes.
      Start-Sleep -Milliseconds 10
      try {
        if (-not (Test-CorsairSignature $bus $address)) { continue }
        $info = Read-CorsairInfo $bus $address
        if (-not $info) { Write-HelperLog ('0x{0:X2} on bus {1} looks like Corsair but its info block did not check out' -f $address, $index); continue }
        $key = '{0}:{1}' -f $index, $address
        $script:ramModules[$key] = @{ bus = $bus; address = $address }
        [void]$found.Add(@{ key = $key; bus = [string]$bus.DeviceName; address = $address; pid = $info.pid; firmware = $info.firmware; protocol = $info.protocol })
      } catch {
        Write-HelperLog ('memory probe 0x{0:X2} on bus {1} failed: {2}' -f $address, $index, $_.Exception.Message)
      }
    }
  }
  return @($found)
}

function Get-MemorySticks {
  $sticks = New-Object System.Collections.ArrayList
  try {
    foreach ($stick in (Get-CimInstance Win32_PhysicalMemory)) {
      [void]$sticks.Add(@{ slot = [string]$stick.DeviceLocator; manufacturer = ([string]$stick.Manufacturer).Trim(); partNumber = ([string]$stick.PartNumber).Trim() })
    }
  } catch { }
  return @($sticks)
}

function Write-CorsairBuffer([string]$key, [int]$bufferId, [byte[]]$data) {
  $module = $ramModules[$key]
  if (-not $module) { throw 'That memory module was not found; look for it again.' }
  if (@(1, 2) -notcontains $bufferId) { throw 'Unknown memory lighting buffer' }
  if ($data.Length -lt 1 -or $data.Length -gt 64) { throw 'Memory lighting data has the wrong size' }
  $bus = $module.bus
  $address = $module.address
  if (-not (Test-CorsairSignature $bus $address)) { throw ('The controller at 0x{0:X2} no longer answers like a Corsair module; nothing written' -f $address) }
  # Reset and rewind the write buffer, fill it byte by byte, then commit only if the controller received it intact.
  [void]$bus.i2c_smbus_write_byte_data([byte]$address, [byte]0x0B, [byte]0)
  [void]$bus.i2c_smbus_write_byte_data([byte]$address, [byte]0x21, [byte]0)
  foreach ($byte in $data) {
    if ($bus.i2c_smbus_write_byte_data([byte]$address, [byte]0x20, [byte]$byte) -lt 0) { throw 'The memory controller did not accept the data' }
  }
  $crc = $bus.i2c_smbus_read_byte_data([byte]$address, [byte]0x42)
  if ($crc -ne (Get-Crc8 $data)) { throw ('The memory controller received garbled data (checksum {0}); nothing applied' -f $crc) }
  [void]$bus.i2c_smbus_write_byte_data([byte]$address, [byte]0x82, [byte]$bufferId)
  # Status bit 3 stays set while the controller is busy applying.
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 10
    $status = $bus.i2c_smbus_read_byte_data([byte]$address, [byte]0x30)
    if ($status -ge 0 -and ($status -band 0x08) -eq 0) { return }
  }
  Write-HelperLog ('memory controller 0x{0:X2} still busy after applying' -f $address)
}

try {
  $computer = New-Object LibreHardwareMonitor.Hardware.Computer
  $computer.IsMotherboardEnabled = $true
  $computer.IsCpuEnabled = $true
  $computer.IsGpuEnabled = $true
  $computer.IsMemoryEnabled = $true
  $computer.IsStorageEnabled = $true
  $computer.IsControllerEnabled = $true
  $computer.Open()

  Send @{ type = 'hello'; token = $Token; elevated = $elevated; driverInstalled = $driverInstalled }

  function Read-Hardware {
    $list = New-Object System.Collections.ArrayList
    $queue = New-Object System.Collections.Queue
    foreach ($hw in $computer.Hardware) { $queue.Enqueue(@($hw, '')) }
    while ($queue.Count -gt 0) {
      $item = $queue.Dequeue()
      $hw = $item[0]
      $hw.Update()
      # The script file is read as ANSI by Windows PowerShell 5.1, so build the dot from its code point.
      $name = if ($item[1]) { "$($item[1]) $([char]0x00B7) $($hw.Name)" } else { $hw.Name }
      $sensors = New-Object System.Collections.ArrayList
      foreach ($sensor in $hw.Sensors) {
        $id = $sensor.Identifier.ToString()
        if ($sensor.Control) { $controls[$id] = $sensor.Control }
        [void]$sensors.Add(@{
            id = $id
            name = $sensor.Name
            type = $sensor.SensorType.ToString()
            value = Num $sensor.Value
            min = Num $sensor.Min
            max = Num $sensor.Max
            software = [bool]($sensor.Control -and $sensor.Control.ControlMode.ToString() -eq 'Software')
          })
      }
      [void]$list.Add(@{ id = $hw.Identifier.ToString(); name = $name; type = $hw.HardwareType.ToString(); sensors = @($sensors) })
      foreach ($sub in $hw.SubHardware) { $queue.Enqueue(@($sub, $name)) }
    }
    return @($list)
  }

  while ($true) {
    $line = $reader.ReadLine()
    if ($null -eq $line) { Write-HelperLog 'pipe closed by the app'; break }
    $request = $null
    try {
      $request = $line | ConvertFrom-Json
      switch ($request.cmd) {
        'read' {
          Send @{ id = $request.id; ok = $true; hardware = (Read-Hardware) }
        }
        'set' {
          $control = $controls[[string]$request.control]
          if (-not $control) { throw "Unknown fan control $($request.control)" }
          $value = [math]::Max(0, [math]::Min(100, [double]$request.value))
          $control.SetSoftware([single]$value)
          $touched[[string]$request.control] = $control
          Send @{ id = $request.id; ok = $true }
        }
        'default' {
          $control = $controls[[string]$request.control]
          if ($control) { $control.SetDefault() }
          $touched.Remove([string]$request.control)
          Send @{ id = $request.id; ok = $true }
        }
        'chipCurveRead' {
          $nct = Get-Nct ([string]$request.control)
          $curve = Use-ChipLock { Read-ChipCurve $nct }
          Send @{ id = $request.id; ok = $true; curve = $curve }
        }
        'chipCurveWrite' {
          $nct = Get-Nct ([string]$request.control)
          $points = @($request.points)
          if ($points.Count -ne 10) { throw 'A chip curve has exactly 10 points' }
          $last = 0
          foreach ($point in $points) {
            if ([int]$point.temp -lt $last -or [int]$point.temp -gt 255 -or [int]$point.duty -lt 0 -or [int]$point.duty -gt 255) {
              throw 'Chip curve points must rise in temperature and stay within 0-255'
            }
            $last = [int]$point.temp
          }
          # Don't let LibreHardwareMonitor's manual mode linger on this header.
          $control = $controls[[string]$request.control]
          if ($touched.ContainsKey([string]$request.control)) { $control.SetDefault(); $touched.Remove([string]$request.control) }
          $curve = Use-ChipLock {
            $mode = Read-Reg $nct $chipModeReg
            $engine = Read-Reg $nct $chipEngineReg
            if ($mode -ne $chipSmartFanIV -or ($engine -band $chipEngineOn) -eq 0) {
              throw ('Header is not in the expected curve mode (0x02={0:X2}, 0x1C={1:X2}); nothing written' -f $mode, $engine)
            }
            # Same order as Armoury Crate: pause the curve engine, write the points, resume it.
            Write-Reg $nct $chipEngineReg ($engine -band (-bnot $chipEngineOn))
            try {
              for ($i = 0; $i -lt 10; $i++) {
                Write-Reg $nct $chipTempRegs[$i] ([int]$points[$i].temp)
                Write-Reg $nct $chipDutyRegs[$i] ([int]$points[$i].duty)
              }
            } finally {
              Write-Reg $nct $chipEngineReg $engine
            }
            Read-ChipCurve $nct
          }
          Write-HelperLog ("chip curve written to " + [string]$request.control)
          Send @{ id = $request.id; ok = $true; curve = $curve }
        }
        'ramScan' {
          Send @{ id = $request.id; ok = $true; memory = @{ modules = (Find-CorsairMemory); sticks = (Get-MemorySticks); buses = @(Get-SmBuses).Count } }
        }
        'ramWrite' {
          $bytes = [byte[]]@($request.bytes | ForEach-Object { [byte][int]$_ })
          Write-CorsairBuffer ([string]$request.key) ([int]$request.buffer) $bytes
          Write-HelperLog ('memory lighting buffer {0} written to {1}' -f [int]$request.buffer, [string]$request.key)
          Send @{ id = $request.id; ok = $true }
        }
        default { throw "Unknown command $($request.cmd)" }
      }
    } catch {
      $id = if ($request) { $request.id } else { $null }
      Send @{ id = $id; ok = $false; error = $_.Exception.Message }
    }
  }
} catch {
  Write-HelperLog ("fatal: " + ($_ | Out-String))
  try { Send @{ type = 'fatal'; error = $_.Exception.Message } } catch { }
} finally {
  foreach ($control in $touched.Values) {
    try { $control.SetDefault() } catch { }
  }
  if ($computer) { try { $computer.Close() } catch { } }
  $stream.Dispose()
  Write-HelperLog 'helper exiting'
}
