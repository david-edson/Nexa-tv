!include MUI2.nsh

Function .onInstSuccess
  HideWindow
  MessageBox MB_ICONINFORMATION|MB_OK "$(^Name) foi instalado com sucesso!$\n$\nO aplicativo será iniciado automaticamente."
FunctionEnd