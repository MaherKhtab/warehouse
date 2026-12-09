# تشغيل نسخة العملاء: الخادم على 3200 + رابط ngrok الثابت. أبقِ النافذتين مفتوحتين.
Set-Location $PSScriptRoot
Start-Process ngrok -ArgumentList 'http','3200' -WindowStyle Minimized
npx next start -p 3200