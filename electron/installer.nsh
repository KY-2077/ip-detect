; 仅在用户真正卸载软件（而非覆盖升级）时，彻底清理安装目录下的 data 缓存文件夹
!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$INSTDIR\data"
  ${endif}
!macroend
