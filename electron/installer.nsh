; 自动更新静默安装时，从环境变量无损读取原安装目录（避免 /D= 参数在空格处被截断）
!macro customInit
  ReadEnvStr $0 "IP_DETECT_UPDATE_DIR"
  ${If} $0 != ""
    StrCpy $INSTDIR $0
  ${EndIf}
!macroend

; 自定义覆盖安装/卸载前进程检测：避免旧版退出清理延迟或子进程占用导致误报「无法关闭」
!macro customCheckAppRunning
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
  ${If} $R0 == 0
    ; 若刚发起自动更新或刚点击关闭窗口，先等待 1 秒让原程序自然退出释放句柄
    Sleep 1000
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
    ${If} $R0 == 0
      ${IfNot} ${isUpdated}
        MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK +2
        Quit
      ${EndIf}

      ${Do}
        DetailPrint `正在关闭运行中的 "${PRODUCT_NAME}"...`
        nsExec::Exec `"$SYSDIR\cmd.exe" /c taskkill /F /T /IM "${APP_EXECUTABLE_FILENAME}"`
        Sleep 800
        ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
        ${If} $R0 != 0
          ${ExitDo}
        ${EndIf}
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY +2
        Quit
      ${Loop}
    ${EndIf}
  ${EndIf}
!macroend

; 仅在用户真正卸载软件（而非覆盖升级）时，彻底清理安装目录下的 data 缓存文件夹
!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$INSTDIR\data"
  ${endif}
!macroend
