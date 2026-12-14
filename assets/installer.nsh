!define MUI_ICON "${NSISDIR}\Contrib\Graphics\Icons\modern-install.ico"
!define MUI_UNICON "${NSISDIR}\Contrib\Graphics\Icons\modern-uninstall.ico"

!define MUI_WELCOMEFINISHPAGE_BITMAP "assets/installer-welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "assets/installer-welcome.bmp"

!define MUI_PAGE_CUSTOMFUNCTION_PRE WelcomePagePre
!define MUI_UNPAGE_CUSTOMFUNCTION_PRE UnWelcomePagePre

!include MUI2.nsh

Function WelcomePagePre
  !insertmacro MUI_HEADERIMAGE_LEFT "assets/installer-sidebar.bmp"
FunctionEnd

Function UnWelcomePagePre
  !insertmacro MUI_HEADERIMAGE_LEFT "assets/installer-sidebar.bmp"
FunctionEnd

Function .onInit
  SetShellVarContext all
FunctionEnd

Function .onInstSuccess
  HideWindow
  MessageBox MB_ICONINFORMATION|MB_OK "$(^Name) foi instalado com sucesso!$\n$\nO aplicativo será iniciado automaticamente."
FunctionEnd