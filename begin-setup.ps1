<#
.SYNOPSIS
  Sets up Nexus from this checkout: checks Node and git, installs dependencies, builds, puts a
  `nexus` command on your PATH, then opens the dashboard. Safe to run again: finished steps are skipped.

.EXAMPLE
  .\begin-setup.ps1              # set up and open the dashboard
  .\begin-setup.ps1 -NoOpen      # set up, print the dashboard link instead of opening it
  .\begin-setup.ps1 -Uninstall   # remove the `nexus` command and its PATH entry (your data stays)
#>
[CmdletBinding()]
param(
  [switch]$NoOpen,
  [switch]$Uninstall,
  [switch]$Yes
)

$ErrorActionPreference = 'Stop'
$Repo = $PSScriptRoot
$BinDir = Join-Path $env:LOCALAPPDATA 'Programs\nexus\bin'
$Shim = Join-Path $BinDir 'nexus.cmd'
$Bundle = Join-Path $Repo 'dist\nexus.mjs'
$MinNode = [version]'24.11.0'
$MinGit = [version]'2.38.0'
$script:Log = New-Object System.Collections.Generic.List[string]

function Write-Step([string]$name, [string]$text) {
  $line = '{0,-10} {1}' -f $name, $text
  Write-Host $line
  $script:Log.Add("$(Get-Date -Format s) $line")
}

function Confirm-Yes([string]$question) {
  if ($Yes) { return $true }
  $answer = Read-Host "$question [y/N]"
  return $answer -match '^(y|yes)$'
}

function Get-ToolVersion([string]$exe, [string]$pattern) {
  $cmd = Get-Command $exe -ErrorAction SilentlyContinue
  if (-not $cmd) { return $null }
  $out = & $cmd.Source --version 2>$null | Out-String
  $m = [regex]::Match($out, $pattern)
  if ($m.Success) { return [version]$m.Groups[1].Value }
  return $null
}

function Update-SessionPath {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Get-UserPathEntries {
  $user = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (-not $user) { return @() }
  return @($user.Split(';') | Where-Object { $_ -ne '' })
}

# ---------- uninstall ----------
if ($Uninstall) {
  if (Test-Path $Shim) { Remove-Item $Shim -Force; Write-Step 'shim' "removed $Shim" }
  else { Write-Step 'shim' 'not installed' }
  $entries = Get-UserPathEntries
  if ($entries -contains $BinDir) {
    $kept = $entries | Where-Object { $_ -ne $BinDir }
    [Environment]::SetEnvironmentVariable('Path', ($kept -join ';'), 'User')
    Write-Step 'path' "removed $BinDir from your PATH"
  } else { Write-Step 'path' 'nothing to remove' }
  Write-Host 'Your data (the vault and the company) is untouched.'
  exit 0
}

# ---------- 1. Node and git ----------
$node = Get-ToolVersion 'node' 'v(\d+\.\d+\.\d+)'
if (-not $node -or $node -lt $MinNode) {
  $have = if ($node) { "Node $node" } else { 'no Node' }
  Write-Step 'node' "$have found; Nexus needs $MinNode or newer"
  if ((Get-Command winget -ErrorAction SilentlyContinue) -and (Confirm-Yes 'Install Node.js LTS with winget? (Windows will ask for permission)')) {
    winget install --id OpenJS.NodeJS.LTS --source winget --accept-package-agreements
    Update-SessionPath
    $node = Get-ToolVersion 'node' 'v(\d+\.\d+\.\d+)'
  }
  if (-not $node -or $node -lt $MinNode) {
    Write-Host 'Install Node.js 24.11 or newer from https://nodejs.org, then run this script again.'
    exit 1
  }
}
Write-Step 'node' "Node $node"

$git = Get-ToolVersion 'git' 'git version (\d+\.\d+\.\d+)'
if (-not $git -or $git -lt $MinGit) {
  $have = if ($git) { "git $git" } else { 'no git' }
  Write-Step 'git' "$have found; Nexus needs $MinGit or newer"
  if ((Get-Command winget -ErrorAction SilentlyContinue) -and (Confirm-Yes 'Install Git with winget?')) {
    winget install --id Git.Git --source winget --accept-package-agreements
    Update-SessionPath
    $git = Get-ToolVersion 'git' 'git version (\d+\.\d+\.\d+)'
  }
  if (-not $git -or $git -lt $MinGit) {
    Write-Host 'Install Git 2.38 or newer from https://git-scm.com, then run this script again.'
    exit 1
  }
}
Write-Step 'git' "git $git"

Push-Location $Repo
try {
  # ---------- 2. dependencies and build ----------
  $lockHash = (Get-FileHash (Join-Path $Repo 'package-lock.json') -Algorithm SHA256).Hash
  $stampFile = Join-Path $Repo 'node_modules\.nexus-setup'
  $installed = (Test-Path $stampFile) -and ((Get-Content $stampFile -Raw).Trim() -eq $lockHash)
  if ($installed) { Write-Step 'install' 'dependencies already match package-lock.json' }
  else {
    Write-Step 'install' 'npm ci (no install scripts run)'
    npm ci --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
    Set-Content -Path $stampFile -Value $lockHash -Encoding ascii
  }

  $rev = (git rev-parse HEAD 2>$null) + '|' + ((git status --porcelain 2>$null) -join "`n")
  $buildStamp = Join-Path $Repo 'dist\.nexus-build'
  $built = (Test-Path $Bundle) -and (Test-Path $buildStamp) -and ((Get-Content $buildStamp -Raw).Trim() -eq $rev.Trim())
  if ($built) { Write-Step 'build' 'already built from this checkout' }
  else {
    Write-Step 'build' 'npm run build (the command and the dashboard)'
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'the build failed' }
    Set-Content -Path $buildStamp -Value $rev.Trim() -Encoding utf8
  }

  # ---------- 3. the `nexus` command ----------
  New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
  $shimText = "@echo off`r`nnode `"$Bundle`" %*`r`n"
  if ((Test-Path $Shim) -and ((Get-Content $Shim -Raw) -eq $shimText)) { Write-Step 'shim' "nexus is at $Shim" }
  else {
    [IO.File]::WriteAllText($Shim, $shimText, (New-Object System.Text.ASCIIEncoding))
    Write-Step 'shim' "installed $Shim"
  }
  $entries = Get-UserPathEntries
  if ($entries -notcontains $BinDir) {
    [Environment]::SetEnvironmentVariable('Path', (($entries + $BinDir) -join ';'), 'User')
    Write-Step 'path' "added $BinDir to your PATH (new terminals see it)"
  } else { Write-Step 'path' 'already on your PATH' }
  $env:Path = "$BinDir;$env:Path"

  # ---------- 4. doctor ----------
  $env:NODE_NO_WARNINGS = '1'
  node $Bundle doctor
  $home_ = (node $Bundle home show --json | ConvertFrom-Json).result.home
  Write-Step 'doctor' "data folder: $home_"

  # ---------- 5. the company and the dashboard ----------
  if (-not (Test-Path (Join-Path $home_ 'config.json'))) {
    Write-Step 'init' 'creating your vault: choose a passphrase, and keep the recovery key it prints'
    node $Bundle init
    if ($LASTEXITCODE -ne 0) { throw 'nexus init failed' }
  } else { Write-Step 'init' 'already set up' }

  $status = node $Bundle vault status --json | ConvertFrom-Json
  if (-not $status.result.running) {
    Write-Step 'vault' 'starting vaultd (it asks for your passphrase)'
    node $Bundle vault start --tcp
  } else { Write-Step 'vault' 'vaultd is already running' }

  $logDir = Join-Path $home_ 'logs'
  New-Item -ItemType Directory -Force -Path $logDir | Out-Null
  Add-Content -Path (Join-Path $logDir 'setup.log') -Value $script:Log -Encoding utf8

  Write-Step 'dashboard' 'opening the dashboard; connect your coding agents under Setup. Ctrl-C stops it.'
  if ($NoOpen) { node $Bundle dashboard --no-open } else { node $Bundle dashboard }
}
finally {
  Pop-Location
}
