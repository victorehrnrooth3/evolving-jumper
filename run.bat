@echo off
setlocal

REM Double-click launcher for the evolution simulator.
REM   1. Ensures a local virtualenv exists (.venv).
REM   2. Installs/refreshes dependencies from requirements.txt.
REM   3. Launches main.py.

pushd "%~dp0"

set "VENV_PY=.venv\Scripts\python.exe"

if not exist "%VENV_PY%" (
    echo.
    echo [run.bat] First-time setup: the evolution simulator needs to install
    echo           the following Python packages into a local virtual
    echo           environment at ".venv":
    echo.
    type requirements.txt
    echo.
    choice /c yn /n /m "Install these dependencies now? [y/n] "
    if errorlevel 2 (
        echo.
        echo [run.bat] Without installing dependencies the programme cannot run.
        echo [run.bat] Aborting.
        goto :error
    )

    echo [run.bat] Creating virtual environment in .venv ...
    py -3 -m venv .venv 2>nul
    if errorlevel 1 (
        python -m venv .venv
    )
    if errorlevel 1 (
        echo [run.bat] Failed to create virtual environment. Make sure Python 3.10+ is installed.
        goto :error
    )

    echo [run.bat] Installing dependencies ...
    "%VENV_PY%" -m pip install --upgrade pip
    "%VENV_PY%" -m pip install -r requirements.txt
    if errorlevel 1 (
        echo [run.bat] Failed to install dependencies.
        goto :error
    )
)

echo [run.bat] Launching evolution simulator ...
"%VENV_PY%" main.py
if errorlevel 1 goto :error

popd
endlocal
exit /b 0

:error
echo.
echo [run.bat] An error occurred. The window will stay open so you can read it.
pause
popd
endlocal
exit /b 1
