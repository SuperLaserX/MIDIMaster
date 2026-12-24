# Runs the helper's tests against the practice window. No window opens; the real pointer is not used.
#   powershell -NoProfile -ExecutionPolicy Bypass -File helpers\zenology\test\run.ps1 [-Only <part of a test name>] [-Set quick|rest|long|all]
# quick: the short run (about 1 minute). rest: what it leaves out, without the long tests. long: a pack of 300, enlarged windows.
param([string]$Only = '', [string]$Set = 'all')
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path (Split-Path -Parent $here) 'src'
$files = @('Core.cs', 'Desk.cs', 'StandIn.cs', 'Ui.cs') | ForEach-Object { Join-Path $src $_ } | Where-Object { Test-Path $_ }
$files += Join-Path $here 'Tests.cs'
Add-Type -Path $files -ReferencedAssemblies System.Windows.Forms, System.Drawing, System.Web.Extensions
$out = [ZenHelper.Tests]::Run($Only, $Set)
Write-Output $out
if ($out -match '# passed [1-9]\d*, failed 0') { exit 0 } else { exit 1 }
