$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:LR_RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Run only on disposable GitHub-hosted Windows runners'
}
$key = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\LiteRedisLiteRedis'
if (Test-Path $key) { throw 'Refusing to change an existing installation' }
$installer = Get-Item 'build/bin/LiteRedis-amd64-installer.exe'
$portable = Get-Item 'build/bin/LiteRedis.exe'
if (!$installer.Length -or !$portable.Length) { throw 'Empty Windows package' }
$expected = (Get-FileHash -LiteralPath $portable.FullName).Hash
$version = (Get-Content -Raw wails.json | ConvertFrom-Json).info.productVersion
$dir = Join-Path $env:RUNNER_TEMP "LiteRedis Test $([guid]::NewGuid())"
$exe = Join-Path $dir 'LiteRedis.exe'
$keep = Join-Path $dir 'keep.txt'
foreach ($pass in 1, 2) {
    # NSIS requires /D= to be last, with no quotes even for spaces.
    $p = Start-Process -FilePath $installer.FullName -ArgumentList "/S /D=$dir" -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "NSIS pass $pass failed: $($p.ExitCode)" }
    $reg = Get-ItemProperty $key
    if ($reg.InstallLocation -ne $dir -or $reg.DisplayIcon -ne $exe -or $reg.DisplayVersion -ne $version) {
        throw 'Incorrect install path or version'
    }
    if ((Get-FileHash -LiteralPath $exe).Hash -ne $expected) { throw 'Incorrect installed executable' }
    if ($pass -eq 1) {
        Set-Content -LiteralPath $keep -Value 'unrelated file'
        Set-Content -LiteralPath $exe -Value 'old version placeholder'
    }
}
if ($env:LR_SMOKE_DUAL_WINDOWS -eq 'true') {
    # Only run this UI test on disposable trial-build machines. Keep both
    # processes in the same user profile, including the WebView2 data folder.
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    $skipLabel = [System.Windows.Automation.OrCondition]::new(
        [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, '先去逛逛'),
        [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, 'Look around first'))
    $skip = [System.Windows.Automation.AndCondition]::new($skipLabel,
        [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button))
    function Wait-Welcome($process) {
        $deadline = [datetime]::UtcNow.AddSeconds(30)
        while ([datetime]::UtcNow -lt $deadline) {
            $process.Refresh()
            if ($process.HasExited) { throw "PID $($process.Id) exited before showing the wizard" }
            if ($process.MainWindowHandle -ne 0 -and $process.Responding) {
                $root = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
                $button = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $skip)
                if ($button) { return $button }
            }
            Start-Sleep -Milliseconds 250
        }
        throw "WebView2 welcome button missing for PID $($process.Id)"
    }
    $originalAppData = $env:APPDATA
    $originalProfile = $env:USERPROFILE
    foreach ($installedFirst in @($true, $false)) {
        $env:APPDATA = Join-Path $env:RUNNER_TEMP "lr-ui-$([guid]::NewGuid())"
        $null = New-Item -ItemType Directory -Path $env:APPDATA
        $env:USERPROFILE = $env:APPDATA
        $paths = if ($installedFirst) { @($exe, $portable.FullName) } else { @($portable.FullName, $exe) }
        $started = @()
        try {
            foreach ($path in $paths) {
                $app = Start-Process -FilePath $path -PassThru
                $started += $app
                $null = Wait-Welcome $app
                Write-Host "WebView2 ready: $path (PID $($app.Id))"
            }
            if ($started[0].Id -eq $started[1].Id) { throw 'Expected two independent processes' }
            foreach ($app in $started) {
                $button = Wait-Welcome $app
                $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
                $config = Join-Path $env:USERPROFILE '.literedis\config\connections.json'
                $deadline = [datetime]::UtcNow.AddSeconds(10)
                do {
                    $saved = $null
                    if (Test-Path -LiteralPath $config) {
                        $saved = Get-Content -Raw -LiteralPath $config | ConvertFrom-Json
                    }
                    if ($saved.settings.onboarding_done) { break }
                    Start-Sleep -Milliseconds 200
                } while ([datetime]::UtcNow -lt $deadline)
                if (!$saved.settings.onboarding_done -or !(Test-Path -LiteralPath "$config.lock")) {
                    throw 'Missing shared onboarding state or sidecar lock'
                }
                if (!$app.CloseMainWindow() -or !$app.WaitForExit(15000) -or $app.ExitCode -ne 0) {
                    throw "Could not close PID $($app.Id) independently"
                }
            }
        } finally {
            $env:APPDATA = $originalAppData
            $env:USERPROFILE = $originalProfile
            foreach ($app in $started) {
                if (!$app.HasExited) { $app.Kill(); $app.WaitForExit() }
            }
        }
    }
}
$p = Start-Process -FilePath (Join-Path $dir 'uninstall.exe') -ArgumentList '/S' -Wait -PassThru
if ($p.ExitCode -ne 0 -or (Test-Path $key) -or (Test-Path $exe) -or !(Test-Path $keep)) {
    throw 'Uninstall did not remove only the application'
}
