; Amee — phần thêm vào bộ cài NSIS của electron-builder (package.json → build.nsis.include).
; Trang "Lối tắt" sau trang chọn thư mục: người dùng tự chọn tạo lối tắt Desktop và/hoặc menu Start.
; electron-builder không tự tạo lối tắt (createDesktopShortcut/createStartMenuShortcut = false); ta tạo ở
; customInstall kèm AppUserModelID (để thông báo Windows hiện đúng tên/biểu tượng) và xoá ở customUnInstall.
; Cài im lặng (/S) bỏ qua trang này và giữ mặc định: tạo cả hai.
; Ngôn ngữ bộ cài: hộp chọn Tiếng Việt / English lúc mở (package.json → installerLanguages + displayLanguageSelector);
; chữ của trang Lối tắt là LangString theo ngôn ngữ đã chọn. Ngôn ngữ đã chọn được ghi vào resources\install-language
; để app dùng làm ngôn ngữ giao diện ở lần mở đầu tiên (src/i18n.ts).

!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include LogicLib.nsh

  Var AmeeDesktopBox
  Var AmeeStartBox
  Var AmeeDesktop
  Var AmeeStart

!endif

; Chèn ngay sau khi nạp ngôn ngữ (addLangs) nên dùng được ${LANG_VIETNAMESE}/${LANG_ENGLISH}.
!macro customHeader
  !ifndef BUILD_UNINSTALLER
    LangString AmeeShortcutTitle ${LANG_VIETNAMESE} "Lối tắt"
    LangString AmeeShortcutTitle ${LANG_ENGLISH} "Shortcuts"
    LangString AmeeShortcutSub ${LANG_VIETNAMESE} "Chọn nơi tạo lối tắt để mở Amee."
    LangString AmeeShortcutSub ${LANG_ENGLISH} "Choose where to create shortcuts for Amee."
    LangString AmeeShortcutNote ${LANG_VIETNAMESE} "Bạn có thể đổi lựa chọn này bằng cách chạy lại bộ cài."
    LangString AmeeShortcutNote ${LANG_ENGLISH} "You can change this later by running the installer again."
    LangString AmeeShortcutDesktop ${LANG_VIETNAMESE} "Tạo lối tắt trên màn hình Desktop"
    LangString AmeeShortcutDesktop ${LANG_ENGLISH} "Create a Desktop shortcut"
    LangString AmeeShortcutStart ${LANG_VIETNAMESE} "Tạo lối tắt trong menu Start"
    LangString AmeeShortcutStart ${LANG_ENGLISH} "Create a Start menu shortcut"
  !endif
!macroend

!macro customInit
  StrCpy $AmeeDesktop ${BST_CHECKED}
  StrCpy $AmeeStart ${BST_CHECKED}
!macroend

; Chèn sau trang chọn thư mục (chỉ có trong bộ cài, đã nạp MUI2 nên dùng được MUI_HEADER_TEXT).
!macro customPageAfterChangeDir
  Page custom AmeeShortcutPage AmeeShortcutPageLeave

  Function AmeeShortcutPage
    !insertmacro MUI_HEADER_TEXT "$(AmeeShortcutTitle)" "$(AmeeShortcutSub)"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 20u "$(AmeeShortcutNote)"
    Pop $0
    ${NSD_CreateCheckbox} 0 26u 100% 12u "$(AmeeShortcutDesktop)"
    Pop $AmeeDesktopBox
    ${NSD_SetState} $AmeeDesktopBox $AmeeDesktop
    ${NSD_CreateCheckbox} 0 44u 100% 12u "$(AmeeShortcutStart)"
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
  ; Keep the Windows notification sender recognizable even without a Start shortcut.
  WriteRegStr SHCTX "Software\Classes\AppUserModelId\${APP_ID}" "DisplayName" "Amee"
  WriteRegStr SHCTX "Software\Classes\AppUserModelId\${APP_ID}" "IconUri" "$INSTDIR\resources\notices\amee.png"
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
  ; Ngôn ngữ đã chọn trong bộ cài → app mở lần đầu bằng ngôn ngữ này (nằm trong thư mục cài, gỡ cài sẽ xoá theo).
  ${If} $LANGUAGE == ${LANG_ENGLISH}
    StrCpy $0 "en"
  ${Else}
    StrCpy $0 "vi"
  ${EndIf}
  ClearErrors
  FileOpen $1 "$INSTDIR\resources\install-language" w
  ${IfNot} ${Errors}
    FileWrite $1 $0
    FileClose $1
  ${EndIf}
  ClearErrors
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    DeleteRegKey SHCTX "Software\Classes\AppUserModelId\${APP_ID}"
    WinShell::UninstShortcut "$DESKTOP\${SHORTCUT_NAME}.lnk"
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
    WinShell::UninstShortcut "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"
    Delete "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"
  ${EndIf}
!macroend
