# Security notes

Streamline's settings page is a website served from the same PC, which is the
pattern that got ASUS DriverHub into trouble. The local server is built so a
web page you visit can't use it:

- **Loopback only.** It listens on `127.0.0.1`, never on the network.
- **Per-launch token.** Every API call needs a 192-bit random token that only
  the tray hands out, in the URL fragment (`#token=…`), which browsers never
  send to servers. The page moves it to `sessionStorage` and clears it from
  the address bar.
- **Host check.** Requests must carry `Host: 127.0.0.1:<port>` or
  `localhost:<port>`, which defeats DNS rebinding.
- **No cross-origin access.** Requests with a foreign `Origin` are refused and
  no CORS headers are sent, so other sites can't read responses.
- **Narrow API.** Inputs are rebuilt from known fields; links can only open
  `https:` URLs; nothing downloads or runs installers.

Restarting Streamline invalidates the token; open the page again from the tray.

## Sensor helper

Fan control needs administrator rights, so only the small sensor helper runs
elevated, never the tray app or its web server.

- It is started only after you turn monitoring on. Installed builds start it
  through a scheduled task the installer registers (see below); development
  builds use a normal UAC prompt.
- It connects out to a named pipe with a random name created by the tray app,
  and must present a random per-launch token before the app talks to it.
- It accepts a short list of commands: read sensors, set a known fan control
  to 0-100%, hand a fan back to the BIOS, read or write a known header's chip
  curve, and look for or write a lighting buffer on Corsair RGB memory. There
  is no command that runs code or touches files.
- Memory lighting never addresses the SPD chips (0x50-0x57) or the DDR5 PMICs
  (0x48-0x4F). It only probes Corsair's controller addresses (0x58-0x5F,
  0x18-0x1F) with reads, writes only to a controller that answered with
  Corsair's signature and a checksummed info block with Corsair's vendor id,
  re-checks that signature before each write, and commits a buffer only when
  the controller's checksum of it matches.
- The web UI never talks to it; fan settings are validated in the main process
  (`sanitizeFanConfig`) before the fan engine uses them.
- LibreHardwareMonitorLib and its dependencies are downloaded from nuget.org
  at pinned versions; `resources/lhm/SHA256SUMS` records what was bundled.

## Silent start (scheduled task)

So that turning on the PC doesn't bring up a UAC prompt for the helper every
time, the installer (which already runs as administrator) registers
`\Streamline\Sensor helper`: a task with no trigger that runs
`StreamlineSensors.ps1 -FromTask` "with highest privileges" as the signed-in
user, inside a headless console so no window appears. Streamline starts it
with `schtasks /Run` when monitoring is on.

Starting an elevated task without a prompt is a trade, so it is fenced in:

- The task only runs the script in the install folder under Program Files,
  which only administrators can change, and loads LibreHardwareMonitorLib from
  the same folder. The task itself can only be changed by administrators; the
  user may only run it.
- The app passes the pipe name and token in `%APPDATA%\Streamline\sensor-launch.json`.
  The helper deletes the file as soon as it reads it, accepts only a pipe
  name and token of the expected shape and a file under a minute old, and
  takes no paths from it.
- Because any program running as you could start the task, the helper checks
  that the process that owns the pipe is this install's `Streamline.exe`
  (`GetNamedPipeServerProcessId`) before it accepts any command, and exits
  otherwise.

The uninstaller stops the helper (fans go back to the BIOS) and deletes the task.
