# Starts the ZENOLOGY helper, or the practice window with the argument "practice".
# Windows 10 or later. Nothing is installed: Windows compiles the files in src\ when the helper starts.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
try {
    Add-Type -AssemblyName System.Windows.Forms
    $files = 'Core.cs', 'Desk.cs', 'StandIn.cs', 'Ui.cs' | ForEach-Object { Join-Path $here "src\$_" }
    Add-Type -Path $files -ReferencedAssemblies System.Windows.Forms, System.Drawing, System.Web.Extensions
    if ($args.Count -gt 0 -and $args[0] -eq 'practice') {
        [ZenHelper.App]::Practice([string[]]@($args | Select-Object -Skip 1))
    } else {
        [ZenHelper.App]::Run($here)
    }
} catch {
    [System.Windows.Forms.MessageBox]::Show("The helper did not start.`r`n`r`n$($_.Exception.Message)", 'ZENOLOGY helper') | Out-Null
    exit 1
}
