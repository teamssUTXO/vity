; Hooks Tauri runs inside its NSIS installer (bundle.windows.nsis.installerHooks).

; "Delete the application data", ticked in the uninstaller, takes the notes too:
; the whole %APPDATA%\vity folder (database, images, backups). Never during an
; update, and never in a silent uninstall, where the box is not shown.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    SetShellVarContext current
    RMDir /r "$APPDATA\vity"
  ${EndIf}
!macroend
