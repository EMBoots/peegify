# Checks the page's scripts for syntax errors (needs Node) and runs tests\UpdateTests.cs.
$ErrorActionPreference = 'Stop'
$fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$out = Join-Path $PSScriptRoot 'dist\test'
New-Item -ItemType Directory -Force $out | Out-Null
foreach ($f in Get-ChildItem "$PSScriptRoot\src\ui\js", "$PSScriptRoot\src\ui\engine" -Filter *.js) { node --check $f.FullName; if ($LASTEXITCODE) { throw "$($f.Name) does not parse" } }
& "$fw\csc.exe" /nologo /target:exe "/out:$out\UpdateTests.exe" "/r:$fw\System.Web.Extensions.dll" "/r:$fw\System.Net.Http.dll" "/r:$fw\System.Security.dll" `
  "$PSScriptRoot\tests\UpdateTests.cs" "$PSScriptRoot\tests\TestProgram.cs" "$PSScriptRoot\src\host\Updates.cs" "$PSScriptRoot\src\host\Cli.cs" "$PSScriptRoot\src\host\Account.cs"
if ($LASTEXITCODE) { throw 'The tests do not compile' }
& "$out\UpdateTests.exe"
if ($LASTEXITCODE) { throw 'Tests failed' }
