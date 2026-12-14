$ErrorActionPreference = 'Stop'
$parent = Get-Process -Id ([int]$env:LR_PARENT)
$null = $parent.Handle
$target = $env:LR_TARGET
$dir = [IO.Path]::GetDirectoryName($target)
$package = $env:LR_PACKAGE
$expected = $env:LR_SHA256
$installed = $env:LR_INSTALLED -eq 'true'
$stage = $null
$backup = $null
$stream = $null
[Console]::WriteLine('ready')
$parent.WaitForExit()

try {
    # An exit confirmation can be deferred. Recheck the digest while holding
    # a read-only share until the installer exits or the copy completes.
    $stream = [IO.File]::OpenRead($package)
    if ((Get-FileHash -InputStream $stream -Algorithm SHA256).Hash -ne $expected) {
        throw 'Package checksum mismatch.'
    }
    if ($installed) {
        # NSIS /D must be last and unquoted, even with spaces in the path.
        $argsForSetup = '/S /D=' + $dir
        $setup = Start-Process -FilePath $package -Verb RunAs -ArgumentList $argsForSetup -PassThru -Wait
        if ($setup.ExitCode -ne 0) { throw ('Installer exit code: ' + $setup.ExitCode) }
    } else {
        $stage = [IO.Path]::Combine($dir, [IO.Path]::GetRandomFileName())
        [IO.File]::Copy($package, $stage)
        $backup = $stage + '.bak'
        [IO.File]::Replace($stage, $target, $backup)
        Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue
    }
} catch {
    $reason = $_.Exception.Message
    if ($backup -and [IO.File]::Exists($backup) -and ![IO.File]::Exists($target)) {
        try { [IO.File]::Move($backup, $target) } catch { $reason += ' Previous version: ' + $backup }
    }
    Add-Type -AssemblyName System.Windows.Forms
    [void][Windows.Forms.MessageBox]::Show(('Update cancelled or failed. Please retry from Settings. ' + $reason), 'LiteRedis')
} finally {
    if ($stream) { $stream.Dispose() }
    if ($stage) { Remove-Item -LiteralPath $stage -Force -ErrorAction SilentlyContinue }
    $download = [IO.Path]::GetDirectoryName($package)
    Remove-Item -LiteralPath $package -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath ([IO.Path]::Combine($download, 'SHA256SUMS')) -Force -ErrorAction SilentlyContinue
    try { [IO.Directory]::Delete($download) } catch {}
}
# Relaunch from the non-elevated helper, including after a cancelled UAC prompt.
if ([IO.File]::Exists($target)) {
    Start-Process -FilePath $target -WorkingDirectory $dir
}
