# Builds Peegify into dist\Peegify with the C# compiler that is part of Windows. Nothing to install.
# The installer is made from that folder by .github\workflows\release.yml.
param([string]$Out = (Join-Path $PSScriptRoot 'dist\Peegify'))
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$md = Join-Path $env:WINDIR 'System32\WinMetadata'
$lib = Join-Path $root 'lib'
New-Item -ItemType Directory -Force $out | Out-Null

$refs = @(
  "$fw\System.Runtime.dll", "$fw\System.Runtime.WindowsRuntime.dll", "$fw\System.Runtime.InteropServices.WindowsRuntime.dll",
  "$fw\System.Web.Extensions.dll", "$fw\System.Net.Http.dll", "$fw\System.Security.dll", "$fw\System.Windows.Forms.dll", "$fw\System.Drawing.dll",
  "$md\Windows.Foundation.winmd", "$md\Windows.Media.winmd", "$md\Windows.Storage.winmd",
  "$lib\Microsoft.Web.WebView2.Core.dll", "$lib\Microsoft.Web.WebView2.WinForms.dll"
) | ForEach-Object { "/r:$_" }
$src = Get-ChildItem (Join-Path $root 'src\host') -Filter *.cs | ForEach-Object FullName
& "$fw\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /warn:4 `
  "/out:$out\Peegify.exe" "/win32icon:$root\src\host\peegify.ico" "/win32manifest:$root\src\host\app.manifest" $refs $src
if ($LASTEXITCODE) { throw 'The build failed. If Peegify is open, close it first.' }

Copy-Item "$lib\*" $out -Force
$ui = Join-Path $out 'ui'
if (Test-Path $ui) { Remove-Item $ui -Recurse -Force }
Copy-Item (Join-Path $root 'src\ui') $ui -Recurse

Write-Host "Built $out\Peegify.exe"
