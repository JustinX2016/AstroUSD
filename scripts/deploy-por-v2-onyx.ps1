<#
.SYNOPSIS
    Pre-Flight Step 0: Stages, validates, deploys, and configures AstroOracle por_v2 on Gno.land Onyx Testnet (onyx-1).
.DESCRIPTION
    Per docs/MVP_IMPLEMENTATION_PLAN.md §1 (Pre-Flight Step 0):
    1. Stages C:\Users\Hi\AstroOracle\gno\r\astrooracle\por_v2 (plus its local oracle_v2 / types_v2
       dependencies) into build/onyx/por_v2, stripping *_test.gno / *_filetest.gno and writing UTF-8 without BOM.
    2. Rewrites namespace imports:
       - por_v2 module        -> gno.land/r/<Namespace>/astrooracle/por_v2
       - p/astrooracle/*      -> gno.land/p/<OracleNamespace>/astrooracle/*
       - r/astrooracle/oracle_v2 -> gno.land/r/<OracleNamespace>/astrooracle/oracle_v2
    3. Scans staged por_v2 sources for any unrewritten gno.land/(p|r)/astrooracle/ paths.
    4. Runs `gno list ./...` inside build/onyx/por_v2 to verify the staged import graph offline.
    5. Unless -StageOnly, idempotently broadcasts `gnokey maketx addpkg` (or -SimulateOnly),
       polls `vm/qfile .../por_v2/gnomod.toml` until Onyx inert activation completes, and
       configures WETH_BRIDGE & IBCUSDC_BRIDGE (AssetType="BRIDGED", minBackingBps=10000, maxAgeSec=300).
#>
[CmdletBinding()]
param(
    [string]$Namespace = "g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x",
    [string]$OracleNamespace = "g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x",
    [string]$AstroOracleRepo = "C:\Users\Hi\AstroOracle",

    [string]$KeyName,
    [string]$Password,
    [string]$PasswordFile,
    [switch]$InsecurePasswordStdin,
    [string]$HomeDir,

    [string]$ChainID = "onyx-1",
    [string]$Remote = "https://rpc.onyx.testnets.gno.land:443",
    [string]$GasFee = "1000000ugnot",
    [string]$GasWanted = "100000000",
    [string]$MaxDeposit = "200000000ugnot",
    [string]$GnokeyBin = "gnokey",
    [string]$GnoBin = "gno",
    [int]$EnableWaitSec = 180,

    [string]$Custodian = "Union-ZK-IBC-Demo",
    [uint64]$MinBackingBps = 10000,
    [int64]$MaxAgeSec = 300,
    [uint64]$MintCapScaled = 0,
    [byte]$WethPoRDecimals = 8,
    [byte]$UsdcPoRDecimals = 6,

    [switch]$StageOnly,
    [switch]$SimulateOnly,
    [switch]$SkipConfigureFeeds
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$StageRoot = Join-Path $RepoRoot "build\onyx\por_v2"
$AstroGno = Join-Path $AstroOracleRepo "gno"
$Utf8NoBom = [System.Text.UTF8Encoding]::new($false)

if (-not (Test-Path (Join-Path $AstroGno "r\astrooracle\por_v2\gnomod.toml"))) {
    throw "AstroOracle por_v2 source not found under: $AstroGno\r\astrooracle\por_v2"
}
if ($Namespace -notmatch '^[a-z0-9][a-z0-9_-]{1,63}$') {
    throw "Invalid -Namespace '$Namespace'"
}
if ($OracleNamespace -notmatch '^[a-z0-9][a-z0-9_-]{1,63}$') {
    throw "Invalid -OracleNamespace '$OracleNamespace'"
}

function Write-Utf8NoBom {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Content
    )
    $parent = Split-Path -Parent $Path
    if ($parent -and -not (Test-Path $parent)) {
        New-Item -ItemType Directory -Force -Path $parent | Out-Null
    }
    [System.IO.File]::WriteAllText($Path, $Content, $Utf8NoBom)
}

function Copy-StageDir {
    param(
        [Parameter(Mandatory = $true)][string]$SourceDir,
        [Parameter(Mandatory = $true)][string]$DestDir,
        [scriptblock]$Transform
    )
    if (-not (Test-Path $SourceDir)) {
        throw "Source directory not found: $SourceDir"
    }
    New-Item -ItemType Directory -Force -Path $DestDir | Out-Null
    Get-ChildItem -Path $SourceDir -File | Where-Object {
        $_.Name -eq "gnomod.toml" -or ($_.Extension -eq ".gno" -and $_.Name -notlike "*_test.gno" -and $_.Name -notlike "*_filetest.gno")
    } | ForEach-Object {
        $text = [System.IO.File]::ReadAllText($_.FullName)
        if ($text.Length -gt 0 -and $text[0] -eq [char]0xFEFF) {
            $text = $text.Substring(1)
        }
        if ($null -ne $Transform) {
            $text = & $Transform $text
        }
        Write-Utf8NoBom -Path (Join-Path $DestDir $_.Name) -Content $text
    }
}

$RewriteOracleMirror = {
    param([string]$Text)
    $t = $Text.Replace("gno.land/p/astrooracle/", "gno.land/p/$OracleNamespace/astrooracle/")
    $t = $t.Replace("gno.land/r/astrooracle/", "gno.land/r/$OracleNamespace/astrooracle/")
    return $t
}

$RewritePoRV2 = {
    param([string]$Text)
    $t = $Text.Replace("gno.land/r/astrooracle/por_v2", "gno.land/r/$Namespace/astrooracle/por_v2")
    $t = $t.Replace("gno.land/p/astrooracle/", "gno.land/p/$OracleNamespace/astrooracle/")
    $t = $t.Replace("gno.land/r/astrooracle/", "gno.land/r/$OracleNamespace/astrooracle/")
    return $t
}

Write-Host "=== [1/4] Staging por_v2 workspace in $StageRoot ===" -ForegroundColor Cyan
if (Test-Path $StageRoot) {
    Remove-Item -Recurse -Force $StageRoot
}
New-Item -ItemType Directory -Force -Path $StageRoot | Out-Null
Write-Utf8NoBom -Path (Join-Path $StageRoot "gnowork.toml") -Content "# Staged Onyx Pre-Flight Step 0 workspace for por_v2`n"

# Mirror live oracle_v2 dependencies so `gno list ./...` resolves 100% offline.
foreach ($rel in @("p\astrooracle\types_v2", "p\astrooracle\verifier_v2", "p\astrooracle\ringbuf_v2", "r\astrooracle\oracle_v2")) {
    $kind = $rel.Substring(0, 1)
    $leaf = Split-Path -Leaf $rel
    Copy-StageDir `
        -SourceDir (Join-Path $AstroGno $rel) `
        -DestDir (Join-Path $StageRoot "$kind\$OracleNamespace\astrooracle\$leaf") `
        -Transform $RewriteOracleMirror
}

# Stage por_v2 target realm under $Namespace.
$PorPkgPath = "gno.land/r/$Namespace/astrooracle/por_v2"
$PorStageDir = Join-Path $StageRoot "r\$Namespace\astrooracle\por_v2"
Copy-StageDir `
    -SourceDir (Join-Path $AstroGno "r\astrooracle\por_v2") `
    -DestDir $PorStageDir `
    -Transform $RewritePoRV2

Write-Host "=== [2/4] Scanning staged por_v2 for unrewritten import paths ===" -ForegroundColor Cyan
$leakHits = @()
Get-ChildItem -Path $PorStageDir -Recurse -File | ForEach-Object {
    $content = [System.IO.File]::ReadAllText($_.FullName, $Utf8NoBom)
    if ($content -match 'gno\.land/(p|r)/astrooracle/') {
        $leakHits += "$($_.FullName): matched $($Matches[0])"
    }
}
if ($leakHits.Count -gt 0) {
    throw ("Unrewritten import paths detected in staged por_v2:`n" + ($leakHits -join "`n"))
}

Write-Host "=== [3/4] Validating staged import graph with gno list ./... ===" -ForegroundColor Cyan
Push-Location $StageRoot
try {
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & $GnoBin list ./... 2>&1 | ForEach-Object { Write-Host ($_.ToString()) }
        $listExit = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPref
    }
    if ($listExit -ne 0) {
        throw "gno list ./... failed in $StageRoot with exit code $listExit"
    }
} finally {
    Pop-Location
}

if ($StageOnly) {
    Write-Host "StageOnly complete. Verified por_v2 staged at: $PorStageDir ($PorPkgPath)" -ForegroundColor Green
    exit 0
}

if ([string]::IsNullOrWhiteSpace($KeyName)) {
    throw "-KeyName is required when not running with -StageOnly."
}
if ($KeyName.StartsWith("-")) {
    throw "-KeyName cannot start with '-'"
}
if ($PasswordFile) {
    if (-not (Test-Path $PasswordFile)) { throw "PasswordFile not found: $PasswordFile" }
    $Password = ([System.IO.File]::ReadAllText($PasswordFile)).Trim()
    $InsecurePasswordStdin = $true
}

function Invoke-GnoKeyTx {
    param([string[]]$TxArgs)
    $fullArgs = @() + $TxArgs
    if ($HomeDir) { $fullArgs = @("-home=$HomeDir") + $fullArgs }
    if ($InsecurePasswordStdin) { $fullArgs = @("-insecure-password-stdin") + $fullArgs }

    $maxAttempts = 6
    $transientRegex = 'unexpected node|GetBlockNode|invalid sequence|timeout|deadline exceeded|unable to send request|dial tcp|EOF|502|503|504|connection reset|i/o timeout'

    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            if ($InsecurePasswordStdin) {
                $out = ($Password + "`n") | & $GnokeyBin @fullArgs 2>&1
            } else {
                $out = & $GnokeyBin @fullArgs 2>&1
            }
            $exitCode = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $prevPref
        }

        $joined = ($out | Out-String)
        $out | ForEach-Object { Write-Host $_ }
        if ($exitCode -eq 0) {
            if (-not $SimulateOnly) { Start-Sleep -Seconds 3 }
            return $joined
        }
        if ($joined -match $transientRegex -and $attempt -lt $maxAttempts) {
            Write-Host "Transient RPC error ($attempt/$maxAttempts), retrying in 5s..." -ForegroundColor Yellow
            Start-Sleep -Seconds 5
            continue
        }
        throw "gnokey transaction failed with exit code $exitCode"
    }
}

function Test-PkgDeployed {
    param([string]$PkgPath)
    $qArgs = @("query", "-remote=$Remote", "-data=$PkgPath/gnomod.toml", "vm/qfile")
    if ($HomeDir) { $qArgs = @("-home=$HomeDir") + $qArgs }

    $maxAttempts = 5
    $transientRegex = 'unexpected node|GetBlockNode|timeout|deadline exceeded|unable to send request|dial tcp|EOF|502|503|504|connection reset|i/o timeout'
    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            $out = & $GnokeyBin @qArgs 2>&1
            $exitCode = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $prevPref
        }
        if ($exitCode -eq 0) { return $true }
        $joined = ($out | Out-String)
        if ($joined -match $transientRegex -and $attempt -lt $maxAttempts) {
            Start-Sleep -Seconds 3
            continue
        }
        return $false
    }
    return $false
}

function Query-RealmJSON {
    param([string]$Expr)
    $cliExpr = $Expr.Replace('"', '\"')
    $qArgs = @("query", "-remote=$Remote", "-data=$cliExpr", "vm/qeval")
    if ($HomeDir) { $qArgs = @("-home=$HomeDir") + $qArgs }
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $out = & $GnokeyBin @qArgs 2>&1
        $exitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPref
    }
    $joined = ($out | Out-String)
    if ($exitCode -ne 0) { throw "vm/qeval failed for ${Expr}: $joined" }
    if ($joined -match 'data:\s*\(?"((?:[^"\\]|\\.)*)"') {
        $jsonText = [System.Text.RegularExpressions.Regex]::Unescape($Matches[1])
        return ($jsonText | ConvertFrom-Json)
    }
    throw "Could not parse JSON string from vm/qeval output for ${Expr}: $joined"
}

$simFlag = if ($SimulateOnly) { "only" } else { "test" }
Write-Host "=== [4/4] Deploying $PorPkgPath to $ChainID ($Remote) [simulate=$simFlag] ===" -ForegroundColor Cyan

if (-not $SimulateOnly -and (Test-PkgDeployed -PkgPath $PorPkgPath)) {
    Write-Host "[SKIP] Already active on-chain: $PorPkgPath" -ForegroundColor Yellow
} else {
    $addArgs = @(
        "maketx", "addpkg",
        "-pkgpath=$PorPkgPath",
        "-pkgdir=$PorStageDir",
        "-chainid=$ChainID",
        "-remote=$Remote",
        "-gas-fee=$GasFee",
        "-gas-wanted=$GasWanted",
        "-simulate=$simFlag",
        "-broadcast"
    )
    if ($MaxDeposit) { $addArgs += "-max-deposit=$MaxDeposit" }
    $addArgs += @("--", $KeyName)

    Write-Host "[ADD] $PorPkgPath" -ForegroundColor Green
    $null = Invoke-GnoKeyTx -TxArgs $addArgs

    if ($SimulateOnly) {
        Write-Host "SimulateOnly complete (no on-chain state mutated)." -ForegroundColor Green
        exit 0
    }

    $deadline = (Get-Date).AddSeconds($EnableWaitSec)
    $activated = $false
    while ((Get-Date) -lt $deadline) {
        if (Test-PkgDeployed -PkgPath $PorPkgPath) {
            Write-Host "[ACTIVE] $PorPkgPath" -ForegroundColor Green
            $activated = $true
            break
        }
        Write-Host "[WAIT] Waiting for Onyx inert activation of $PorPkgPath ..." -ForegroundColor DarkYellow
        Start-Sleep -Seconds 6
    }
    if (-not $activated) {
        throw "Timed out after ${EnableWaitSec}s waiting for inert activation of $PorPkgPath"
    }
}

if (-not $SkipConfigureFeeds) {
    Write-Host "=== Configuring WETH_BRIDGE & IBCUSDC_BRIDGE reserve feeds ===" -ForegroundColor Cyan
    $porState = Query-RealmJSON "$PorPkgPath.ExportPoRJSON()"
    $existingIds = @()
    if ($null -ne $porState -and $null -ne $porState.reserves) {
        foreach ($r in $porState.reserves) {
            if ($null -ne $r.reserve_id) { $existingIds += [string]$r.reserve_id }
        }
    }

    $feeds = @(
        @{ Id = "WETH_BRIDGE";    Symbol = "wETH";    Decimals = "$WethPoRDecimals" },
        @{ Id = "IBCUSDC_BRIDGE"; Symbol = "ibcUSDC"; Decimals = "$UsdcPoRDecimals" }
    )

    foreach ($f in $feeds) {
        if ($existingIds -contains $f.Id) {
            Write-Host "[SKIP] Reserve feed already configured: $($f.Id)" -ForegroundColor Yellow
            continue
        }
        $callArgs = @(
            "maketx", "call",
            "-pkgpath=$PorPkgPath",
            "-func=ConfigureReserveFeed",
            "-args=$($f.Id)",
            "-args=$($f.Symbol)",
            "-args=$Custodian",
            "-args=BRIDGED",
            "-args=$($f.Decimals)",
            "-args=$MinBackingBps",
            "-args=$MaxAgeSec",
            "-args=$MintCapScaled",
            "-chainid=$ChainID",
            "-remote=$Remote",
            "-gas-fee=$GasFee",
            "-gas-wanted=$GasWanted",
            "-simulate=test",
            "-broadcast"
        )
        if ($MaxDeposit) { $callArgs += "-max-deposit=$MaxDeposit" }
        $callArgs += @("--", $KeyName)

        Write-Host "[CALL] $PorPkgPath.ConfigureReserveFeed($($f.Id), $($f.Symbol), BRIDGED, minBackingBps=$MinBackingBps, maxAgeSec=$MaxAgeSec)" -ForegroundColor Green
        $null = Invoke-GnoKeyTx -TxArgs $callArgs
    }
}

Write-Host "Pre-Flight Step 0 (por_v2 on $ChainID) completed successfully." -ForegroundColor Green
Write-Host "Next: push initial 3-of-4 signed UpdateReservePacked attestations, then run scripts/deploy-onyx.ps1." -ForegroundColor Cyan
