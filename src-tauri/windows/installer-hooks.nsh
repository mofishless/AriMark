!define ARIMARK_MARKDOWN_PROGID "${BUNDLEID}.markdown"
!define ARIMARK_CAPABILITIES "Software\${BUNDLEID}\Capabilities"

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\.md\OpenWithProgids" "${ARIMARK_MARKDOWN_PROGID}" ""
  WriteRegStr SHCTX "Software\Classes\.markdown\OpenWithProgids" "${ARIMARK_MARKDOWN_PROGID}" ""
  WriteRegStr SHCTX "${ARIMARK_CAPABILITIES}" "ApplicationName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${ARIMARK_CAPABILITIES}" "ApplicationDescription" "Markdown reader and editor"
  WriteRegStr SHCTX "${ARIMARK_CAPABILITIES}\FileAssociations" ".md" "${ARIMARK_MARKDOWN_PROGID}"
  WriteRegStr SHCTX "${ARIMARK_CAPABILITIES}\FileAssociations" ".markdown" "${ARIMARK_MARKDOWN_PROGID}"
  WriteRegStr SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}" "${ARIMARK_CAPABILITIES}"
  !insertmacro UPDATEFILEASSOC
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue SHCTX "Software\Classes\.md\OpenWithProgids" "${ARIMARK_MARKDOWN_PROGID}"
  DeleteRegValue SHCTX "Software\Classes\.markdown\OpenWithProgids" "${ARIMARK_MARKDOWN_PROGID}"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}"
  DeleteRegKey SHCTX "${ARIMARK_CAPABILITIES}"
  DeleteRegKey /ifempty SHCTX "Software\${BUNDLEID}"
  !insertmacro UPDATEFILEASSOC
!macroend
