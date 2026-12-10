# Publishes the next GitHub Release (r1, r2, ...) from a local tag, so the local repository always records the release.
# Usage (PowerShell, from the repository): .\scripts\release.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

function Invoke-Step([string]$What, [scriptblock]$Run) {
    & $Run
    if ($LASTEXITCODE -ne 0) { throw "$What failed (exit $LASTEXITCODE); later steps were not run." }
}

# Next number after the highest release tag, including tags created on GitHub (first release: r1)
Invoke-Step 'git fetch --tags' { git fetch --tags }
$latest = (git tag --list | ForEach-Object { if ($_ -match '^r(\d+)$') { [int]$Matches[1] } } | Measure-Object -Maximum).Maximum
$Tag = "r$($latest + 1)"

Invoke-Step "git tag $Tag" { git tag $Tag }
Invoke-Step "git push origin $Tag" { git push origin $Tag }
Invoke-Step "gh release create $Tag" { gh release create $Tag --verify-tag --title $Tag --notes= }
"Released $Tag."
