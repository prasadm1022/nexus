<#
.SYNOPSIS
  Connects a coding agent to Nexus (adds the `nexus` MCP server to the agent's user config).
  The dashboard's Setup tab does the same with one click; this is for terminals.

.EXAMPLE
  .\connect-agent.ps1                        # list the agents found and whether each is connected
  .\connect-agent.ps1 claude-code            # show the change, then apply it after a yes
  .\connect-agent.ps1 cursor -Yes            # apply without asking
  .\connect-agent.ps1 codex -Disconnect
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)][string]$Agent,
  [switch]$Disconnect,
  [switch]$Yes
)
$ErrorActionPreference = 'Stop'
$Bundle = Join-Path $PSScriptRoot 'dist\nexus.mjs'
if (-not (Test-Path $Bundle)) { Write-Host 'Nexus is not built yet; run .\begin-setup.ps1 first.'; exit 1 }
$env:NODE_NO_WARNINGS = '1'
if (-not $Agent) { node $Bundle agents list; exit $LASTEXITCODE }
$action = if ($Disconnect) { 'disconnect' } else { 'connect' }
if (-not $Yes) {
  node $Bundle agents $action $Agent
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  $answer = Read-Host 'Write this change? [y/N]'
  if ($answer -notmatch '^(y|yes)$') { Write-Host 'Nothing written.'; exit 0 }
}
node $Bundle agents $action $Agent --yes
exit $LASTEXITCODE
