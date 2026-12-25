; Streamline's additions to electron-builder's NSIS installer.
;
; Install:   registers the scheduled task that starts the sensor helper as
;            administrator without a UAC prompt at every sign-in, and offers
;            to install the PawnIO driver when it is missing.
; Uninstall: stops the helper (fans go back to the BIOS), removes the task and
;            the sign-in entry, and asks whether to delete Streamline's settings.
;
; The installer runs elevated (perMachine), so this is the one moment
; Streamline needs administrator rights.

!define STREAMLINE_TASK "\Streamline\Sensor helper"
!define STREAMLINE_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"

!macro streamlinePowerShell SCRIPT_ARGS
  ; The installer is 32-bit; Sysnative reaches the 64-bit PowerShell.
  ${if} ${FileExists} "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
    nsExec::ExecToLog '"$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\sensors\StreamlineTask.ps1" ${SCRIPT_ARGS}'
  ${else}
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\sensors\StreamlineTask.ps1" ${SCRIPT_ARGS}'
  ${endif}
  Pop $0
!macroend

!macro customInstall
  DetailPrint "Setting up silent start for the sensor helper"
  !insertmacro streamlinePowerShell "-Register"
  ${if} $0 != 0
    DetailPrint "Could not register the sensor helper task (exit $0); Streamline will ask for administrator rights instead"
  ${endif}

  ; LibreHardwareMonitor reaches the fan chip and the memory SMBus through PawnIO.
  SetRegView 64
  ReadRegStr $1 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\PawnIO" "DisplayName"
  SetRegView 32
  ${if} $1 == ""
  ${andIfNot} ${Silent}
    MessageBox MB_YESNO|MB_ICONQUESTION "Streamline needs the free, signed PawnIO driver to read fans, temperatures and memory lighting.$\r$\n$\r$\nInstall it now with winget?" IDNO streamline_skip_pawnio
      nsExec::ExecToLog 'winget install --exact --id namazso.PawnIO --silent --accept-source-agreements --accept-package-agreements'
      Pop $2
      ${if} $2 != 0
        MessageBox MB_OK|MB_ICONINFORMATION "winget could not install PawnIO (code $2). The download page will open so you can install it yourself."
        ExecShell "open" "https://pawnio.eu/"
      ${endif}
    streamline_skip_pawnio:
  ${endif}
!macroend

!macro customUnInstall
  ; Ending the task stops the helper, which hands every fan back to the BIOS
  ; and releases the files under resources\ so they can be removed.
  nsExec::ExecToLog '"$SYSDIR\schtasks.exe" /End /TN "${STREAMLINE_TASK}"'
  Pop $0
  Sleep 1500

  ${ifNot} ${isUpdated}
    !insertmacro streamlinePowerShell "-Unregister"

    ; The sign-in entry Electron wrote (setLoginItemSettings names it after the app id).
    DeleteRegValue HKCU "${STREAMLINE_RUN_KEY}" "com.jerricp.streamline"
    DeleteRegValue HKCU "${STREAMLINE_RUN_KEY}" "Streamline"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "com.jerricp.streamline"

    ${ifNot} ${Silent}
      MessageBox MB_YESNO|MB_ICONQUESTION "Also delete your Streamline settings (lighting, fan curves, logs)?" IDNO streamline_keep_data
        ; Electron keeps app data per user, whatever the install mode.
        SetShellVarContext current
        RMDir /r "$APPDATA\Streamline"
        SetShellVarContext all
      streamline_keep_data:
    ${endif}
  ${endif}
!macroend
