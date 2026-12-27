$ErrorActionPreference = 'Stop'
& schtasks.exe /Delete /TN 'Codex SaaS Software News Digest' /F
if ($LASTEXITCODE -ne 0) { throw "Task removal failed with exit code $LASTEXITCODE." }
