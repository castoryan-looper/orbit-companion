# Run locally on the signing computer. The signing key never leaves it.
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if(-not (Test-Path -LiteralPath 'build\orbit-debug.keystore')){throw 'Existing signing key required'}
if(git status --porcelain){throw 'Commit the release source before publishing'}
node --test tests/tasks.test.mjs tests/delta.test.mjs tests/connect-pc.test.mjs tests/queue-dispatch.test.mjs tests/transcript.test.mjs
if($LASTEXITCODE){throw 'Tests failed'}
.\build.ps1
.\build.ps1 -Compact
.\build.ps1 -Edge
python tools/package.py
if($LASTEXITCODE){throw 'Artifact check failed'}
python tools/publish.py
if($LASTEXITCODE){throw 'Release incomplete. Check the remote tag and draft before retrying.'}
