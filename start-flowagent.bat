@echo off
:: FlowAgent startup script
:: Drop this file into your Windows Startup folder so FlowAgent starts at login.
:: To open the Startup folder: Win+R → shell:startup → Enter
::
:: What this starts:
::   1. The FlowAgent daemon (Fastify + SQLite, port 9099)
::   2. A static server serving the production build (port 4173)
::
:: First time: run  npm run build  inside the FlowMap folder,
:: then install the PWA from http://localhost:4173 using Chrome's
:: "Install page as app" button in the address bar.
:: After that, just use the desktop shortcut — no Claude Code needed.

set FLOWAGENT_DIR=C:\Users\JenoU\Desktop\FlowMap

:: Start daemon in a minimised background window
start /min "FlowAgent Daemon" cmd /c "cd /d %FLOWAGENT_DIR%\daemon && npm start"

:: Start the static preview server in a minimised background window
:: The production build in dist/ must already exist (npm run build)
start /min "FlowAgent UI" cmd /c "cd /d %FLOWAGENT_DIR% && npm run preview -- --host 127.0.0.1 --port 4173"
