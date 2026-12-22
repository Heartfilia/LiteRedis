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
$failure = $null
$download = [IO.Path]::GetDirectoryName($package)
$leasePath = [IO.Path]::Combine($download, '.active')
# Take over the download before signalling readiness. A deferred restart can
# last longer than the age threshold used by a second LiteRedis process.
$lease = [IO.File]::Open($leasePath, 'Open', 'Read', 'ReadWrite')
[Console]::WriteLine('ready')
$parent.WaitForExit()

try {
    # An exit confirmation can be deferred. Recheck the digest while holding
    # a read-only share until the installer exits or the copy completes.
    $operation = 'Verify update package'
    $stream = [IO.File]::OpenRead($package)
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $actual = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '')
    } finally {
        $sha.Dispose()
    }
    if ($actual -ne $expected) {
        throw 'Package checksum mismatch.'
    }
    if ($installed) {
        $operation = 'Run installer'
        # NSIS /D must be last and unquoted, even with spaces in the path.
        $argsForSetup = '/S /D=' + $dir
        $setup = Start-Process -FilePath $package -Verb RunAs -ArgumentList $argsForSetup -PassThru -Wait
        if ($setup.ExitCode -ne 0) { throw ('Installer exit code: ' + $setup.ExitCode) }
    } else {
        # Copy from the verified handle rather than reopening the package.
        $operation = 'Stage portable executable'
        $stream.Position = 0
        $candidate = [IO.Path]::Combine($dir, [IO.Path]::GetRandomFileName())
        $output = [IO.File]::Open($candidate, 'CreateNew', 'Write', 'None')
        $stage = $candidate
        try { $stream.CopyTo($output) } finally { $output.Dispose() }
        $operation = 'Replace portable executable'
        $backup = $stage + '.bak'
        [IO.File]::Replace($stage, $target, $backup)
        Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue
    }
} catch {
    $failure = $operation + ' (line ' + $_.InvocationInfo.ScriptLineNumber + '): ' + $_.Exception.GetBaseException().Message
    if ($backup -and [IO.File]::Exists($backup) -and ![IO.File]::Exists($target)) {
        try { [IO.File]::Move($backup, $target) } catch { $failure += ' Previous version: ' + $backup }
    }
} finally {
    if ($stream) { $stream.Dispose() }
    if ($stage) { Remove-Item -LiteralPath $stage -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $package -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath ([IO.Path]::Combine($download, 'SHA256SUMS')) -Force -ErrorAction SilentlyContinue
    $lease.Dispose()
    Remove-Item -LiteralPath $leasePath -Force -ErrorAction SilentlyContinue
    try { [IO.Directory]::Delete($download) } catch {}
}
if ($failure) {
    if ($env:LR_UPDATE_DIAGNOSTICS -eq 'true') {
        [Console]::Error.WriteLine($failure)
    } else {
        Add-Type -AssemblyName System.Windows.Forms
        [void][Windows.Forms.MessageBox]::Show(('Update cancelled or failed. Please retry from Settings. ' + $failure), 'LiteRedis')
    }
}
# Relaunch from the non-elevated helper, including after a cancelled UAC prompt.
if ([IO.File]::Exists($target)) {
    Start-Process -FilePath $target -WorkingDirectory $dir
}
