# PreToolUse hook: once the first release exists (a local tag r1, r2, ...), a git commit made on main
# is redirected to branch develop (created the first time, reused after that). Before the first
# release, or on any other branch, it does nothing and the command runs unchanged.
# -Decision is the permission decision returned with the rewritten command: "ask" or "allow".
param([ValidateSet('ask', 'allow')][string]$Decision = 'ask')

[Console]::InputEncoding = [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$hook = [Console]::In.ReadToEnd() | ConvertFrom-Json
$command = [string]$hook.tool_input.command
if ($command -notmatch '\bgit\b[^;&|\r\n]*\bcommit\b') { exit 0 }

$repo = $env:CLAUDE_PROJECT_DIR
if ((git -C $repo branch --show-current) -ne 'main') { exit 0 }
$release = git -C $repo tag --list | Where-Object { $_ -match '^r\d+$' } | Select-Object -First 1
if (-not $release) { exit 0 }

git -C $repo show-ref --verify --quiet refs/heads/develop
$switch = if ($LASTEXITCODE -eq 0) { 'git switch develop' } else { 'git switch -c develop' }

# The original command runs only if the switch succeeded, so a failed switch never commits to main.
$tool = $hook.tool_input
$tool.command = if ($hook.tool_name -eq 'PowerShell') {
    "$switch; if (`$LASTEXITCODE -eq 0) {`n$command`n}"
} else {
    "$switch && {`n$command`n}"
}

@{
    hookSpecificOutput = @{
        hookEventName            = 'PreToolUse'
        permissionDecision       = $Decision
        permissionDecisionReason = "Release $release exists: this commit goes to branch develop instead of main."
        updatedInput             = $tool
    }
} | ConvertTo-Json -Depth 10 -Compress
