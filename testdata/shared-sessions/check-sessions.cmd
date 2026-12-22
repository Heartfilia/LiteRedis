@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not defined TEMP exit /b 1
set "APPDATA=%TEMP%\LR-shared-%RANDOM%-%RANDOM%"
mkdir "%APPDATA%" || exit /b 1
set "USERPROFILE=%APPDATA%"
set "LITEREDIS_TEST_SESSION="
set "LITEREDIS_STORE_INSTANCE="
set "LITEREDIS_TEST_WRITER="
set "LITEREDIS_TEST_STORE="
"checks\config.test.exe" -test.v -test.timeout=120s "-test.run=^TestShared"
if errorlevel 1 goto failed
"checks\session-check.test.exe" -test.v -test.timeout=120s "-test.run=^TestSharedAppSessions$"
if errorlevel 1 goto failed
echo Both backend checks passed. Desktop UI checks are separate.
pause
exit /b 0
:failed
echo Check failed. Please save the output above.
pause
exit /b 1
