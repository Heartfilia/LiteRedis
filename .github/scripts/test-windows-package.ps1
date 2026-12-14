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
$p = Start-Process -FilePath (Join-Path $dir 'uninstall.exe') -ArgumentList '/S' -Wait -PassThru
if ($p.ExitCode -ne 0 -or (Test-Path $key) -or (Test-Path $exe) -or !(Test-Path $keep)) {
    throw 'Uninstall did not remove only the application'
}
