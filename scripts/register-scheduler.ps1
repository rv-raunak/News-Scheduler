$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
try {
    npm.cmd run config:check
    if ($LASTEXITCODE -ne 0) {
        throw 'Fill the required values in the ignored .env file before registering the task.'
    }
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Build failed; task was not registered.' }

    $taskName = 'Codex SaaS Software News Digest'
    $runner = Join-Path $PSScriptRoot 'run-digest.cmd'
    $startAt = (Get-Date).AddMinutes(2).ToString('HH:mm')
    $taskRun = '"' + $runner + '"'
    & schtasks.exe /Create /SC HOURLY /MO 2 /TN $taskName /TR $taskRun /ST $startAt /RL LIMITED /IT /F
    if ($LASTEXITCODE -ne 0) { throw "Task Scheduler registration failed with exit code $LASTEXITCODE." }
    Write-Output "Registered '$taskName' to run every two hours while this Windows user is signed in."
} finally {
    Pop-Location
}
