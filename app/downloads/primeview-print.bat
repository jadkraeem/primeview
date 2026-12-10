@echo off
rem PrimeView: بيضيف الطباعة المباشرة (بلا نافذة) لتطبيق PrimeView المثبت على هالجهاز
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "$f='%~f0'; iex ((Get-Content -LiteralPath $f -Encoding UTF8 | Select-Object -Skip 7) -join [char]10)"
echo.
pause
exit /b
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$shell = New-Object -ComObject Shell.Application   # بيدعم أسماء الاختصارات العربية
$dirs = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('CommonDesktopDirectory'),
  [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('CommonPrograms'),
  (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'))
Write-Host ''
Write-Host '  PrimeView — الطباعة المباشرة بدون نافذة'
Write-Host '  ----------------------------------------'
$n = 0
foreach ($d in $dirs) {
  if (-not $d -or -not (Test-Path -LiteralPath $d)) { continue }
  Get-ChildItem -LiteralPath $d -Recurse -Filter *.lnk -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -match 'PrimeView' } | ForEach-Object {
    $l = $shell.Namespace($_.DirectoryName).ParseName($_.Name).GetLink
    # تطبيق PrimeView المثبّت بس (الاختصارات اللي فيها --app-id)
    if ($l.Arguments -match '--app-id') {
      if ($l.Arguments -notmatch '--kiosk-printing') { $l.Arguments = ($l.Arguments.Trim() + ' --kiosk-printing'); $l.Save() }
      Write-Host ('  ✓ ' + $_.BaseName)
      $n++
    }
  }
}
Write-Host ''
if ($n -eq 0) {
  Write-Host '  ما لقينا تطبيق PrimeView مثبّت على هالجهاز.'
  Write-Host '  ثبّت التطبيق من المتصفح (زر التثبيت بشريط العنوان)، وبعدين شغّل هالملف مرة تانية.'
} else {
  Write-Host '  تمام! الخطوة الأخيرة:'
  Write-Host '  1) سكّر كل نوافذ Chrome و Edge (حتى الأيقونة الصغيرة جنب الساعة إذا موجودة).'
  Write-Host '  2) خلّي طابعة الفواتير هي الطابعة الافتراضية بويندوز.'
  Write-Host '  3) افتح التطبيق من أيقونته: الفواتير وأوراق المطبخ بتنطبع لحالها بدون نافذة.'
}
