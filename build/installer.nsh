; Amee — phần thêm vào bộ cài NSIS của electron-builder (package.json → build.nsis.include).
; Trang "Lối tắt" sau trang chọn thư mục: người dùng tự chọn tạo lối tắt Desktop và/hoặc menu Start.
; electron-builder không tự tạo lối tắt (createDesktopShortcut/createStartMenuShortcut = false); ta tạo ở
; customInstall kèm AppUserModelID (để thông báo Windows hiện đúng tên/biểu tượng) và xoá ở customUnInstall.
; Cài im lặng (/S) bỏ qua trang này và giữ mặc định: tạo cả hai.

!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include LogicLib.nsh

  Var AmeeDesktopBox
  Var AmeeStartBox
  Var AmeeDesktop
  Var AmeeStart

!endif

!macro customInit
  StrCpy $AmeeDesktop ${BST_CHECKED}
  StrCpy $AmeeStart ${BST_CHECKED}
!macroend

; Chèn sau trang chọn thư mục (chỉ có trong bộ cài, đã nạp MUI2 nên dùng được MUI_HEADER_TEXT).
!macro customPageAfterChangeDir
  Page custom AmeeShortcutPage AmeeShortcutPageLeave

  Function AmeeShortcutPage
    !insertmacro MUI_HEADER_TEXT "Lối tắt" "Chọn nơi tạo lối tắt để mở Amee."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 20u "Bạn có thể đổi lựa chọn này bằng cách chạy lại bộ cài."
    Pop $0
    ${NSD_CreateCheckbox} 0 26u 100% 12u "Tạo lối tắt trên màn hình Desktop"
    Pop $AmeeDesktopBox
    ${NSD_SetState} $AmeeDesktopBox $AmeeDesktop
    ${NSD_CreateCheckbox} 0 44u 100% 12u "Tạo lối tắt trong menu Start"
    Pop $AmeeStartBox
    ${NSD_SetState} $AmeeStartBox $AmeeStart
    nsDialogs::Show
  FunctionEnd

  Function AmeeShortcutPageLeave
    ${NSD_GetState} $AmeeDesktopBox $AmeeDesktop
    ${NSD_GetState} $AmeeStartBox $AmeeStart
  FunctionEnd
!macroend

!macro customInstall
  ; Lần cài lại/cập nhật: bỏ lối tắt cũ rồi tạo lại đúng theo lựa chọn mới.
  Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
  Delete "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"
  ${If} $AmeeDesktop == ${BST_CHECKED}
    CreateShortCut "$DESKTOP\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
    ClearErrors
    WinShell::SetLnkAUMI "$DESKTOP\${SHORTCUT_NAME}.lnk" "${APP_ID}"
  ${EndIf}
  ${If} $AmeeStart == ${BST_CHECKED}
    CreateShortCut "$SMPROGRAMS\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
    ClearErrors
    WinShell::SetLnkAUMI "$SMPROGRAMS\${SHORTCUT_NAME}.lnk" "${APP_ID}"
  ${EndIf}
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    WinShell::UninstShortcut "$DESKTOP\${SHORTCUT_NAME}.lnk"
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
    WinShell::UninstShortcut "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"
    Delete "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"
  ${EndIf}
!macroend
