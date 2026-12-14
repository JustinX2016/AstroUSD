<#
.SYNOPSIS
    Stages, validates, deploys (Levels 1-4 DAG), and bootstraps the aUSD protocol on Gno.land Onyx Testnet (onyx-1).
.DESCRIPTION
    Mirrors AstroPerp's proven Onyx deployment flow (docs/TECHNICAL_SPEC.md §1.2, docs/MVP_IMPLEMENTATION_PLAN.md):
    1. Runs pre-flight `gno test -v ./p/ausd/... ./r/ausd/...` (unless -SkipTests).
    2. Stages non-test sources into build/onyx/gno with namespace rewrites (UTF-8 no BOM):
       - aUSD packages & realms -> gno.land/<p|r>/<Namespace>/<Prefix>/<pkg>
       - Live AstroOracle v2 + por_v2 mirrors -> gno.land/<p|r>/<OracleNamespace>/astrooracle/<pkg>
       - Standard library mirrors (p/nt/*, r/nt/grc20reg/v0, transitive deps) preserved for offline `gno list ./...`
    3. Asserts zero unrewritten gno.land/(p|r)/(ausd|astrooracle)/ paths remain in staged aUSD sources.
    4. Runs `gno list ./...` inside build/onyx/gno to verify the staged DAG.
    5. Unless -StageOnly:
       - Checks Pre-Flight Step 0 (`por_v2`) is active on-chain.
       - Deploys Levels 1-4 idempotently with `gnokey maketx addpkg` (-flag=val + `-- $KeyName`)
         and polls `vm/qfile <pkg>/gnomod.toml` for Onyx inert activation.
       - Queries deployed realm addresses & grc20reg keys, writes `.env.onyx` and `web/public/deployment-onyx.json`.
       - With -Bootstrap: wires minters, stability pools, oracle feeds, "ugnot" & "weth" branches,
         and PSM "ibcUSDC" asset, then verifies CheckInvariants().
#>
[CmdletBinding()]
param(
    [string]$Namespace = "g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x",
    [string]$Prefix = "ausd",
    [string]$OracleNamespace = "g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x",

    [string]$KeyName,
    [string]$Password,
    [string]$PasswordFile,
    [switch]$InsecurePasswordStdin,
    [string]$HomeDir,

    [string]$ChainID = "onyx-1",
    [string]$Remote = "https://rpc.onyx.testnets.gno.land:443",
    [string]$GnoWebUrl = "https://onyx.testnets.gno.land",
    [string]$GasFee = "1000000ugnot",
    [string]$GasWanted = "150000000",
    [string]$MaxDeposit = "200000000ugnot",
    [string]$GnokeyBin = "gnokey",
    [string]$GnoBin = "gno",
    [int]$EnableWaitSec = 180,

    [switch]$SkipTests,
    [switch]$SkipMocks,
    [switch]$StageOnly,
    [switch]$SimulateOnly,
    [switch]$AllowInert,
    [switch]$Bootstrap
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$GnoRoot = Join-Path $RepoRoot "gno"
$StageRoot = Join-Path $RepoRoot "build\onyx\gno"
$Utf8NoBom = [System.Text.UTF8Encoding]::new($false)

if ($Namespace -notmatch '^[a-z0-9][a-z0-9_-]{1,63}$') { throw "Invalid -Namespace '$Namespace'" }
if ($Prefix -notmatch '^[a-z][a-z0-9_]{0,31}$') { throw "Invalid -Prefix '$Prefix'" }
if ($OracleNamespace -notmatch '^[a-z0-9][a-z0-9_-]{1,63}$') { throw "Invalid -OracleNamespace '$OracleNamespace'" }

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

$RewriteAstroOracle = {
    param([string]$Text)
    $t = $Text.Replace("gno.land/p/astrooracle/", "gno.land/p/$OracleNamespace/astrooracle/")
    $t = $t.Replace("gno.land/r/astrooracle/", "gno.land/r/$OracleNamespace/astrooracle/")
    return $t
}

$RewriteAUSD = {
    param([string]$Text)
    $t = $Text.Replace("gno.land/p/ausd/", "gno.land/p/$Namespace/$Prefix/")
    $t = $t.Replace("gno.land/r/ausd/", "gno.land/r/$Namespace/$Prefix/")
    $t = $t.Replace("gno.land/p/astrooracle/", "gno.land/p/$OracleNamespace/astrooracle/")
    $t = $t.Replace("gno.land/r/astrooracle/", "gno.land/r/$OracleNamespace/astrooracle/")
    return $t
}

# Canonical strict DAG order (TECHNICAL_SPEC.md §1.2)
$AusdDag = @(
    # Level 1: Pure stateless packages
    @{ Level = 1; Kind = "p"; Rel = "fp" },
    @{ Level = 1; Kind = "p"; Rel = "types" },
    @{ Level = 1; Kind = "p"; Rel = "math" },
    # Level 2: Core token, oracle/PoR adapters, testnet bridged mocks
    @{ Level = 2; Kind = "r"; Rel = "ausd" },
    @{ Level = 2; Kind = "r"; Rel = "oracle_adapter" },
    @{ Level = 2; Kind = "r"; Rel = "por_guard" }
)
if (-not $SkipMocks) {
    $AusdDag += @(
        @{ Level = 2; Kind = "r"; Rel = "mock_bridged/mock_weth" },
        @{ Level = 2; Kind = "r"; Rel = "mock_bridged/mock_ibcusdc" }
    )
}
$AusdDag += @(
    # Level 3: Isolated per-branch Stability Pool
    @{ Level = 3; Kind = "r"; Rel = "stability_pool" },
    # Level 4: Orchestration realms
    @{ Level = 4; Kind = "r"; Rel = "cdp_engine" },
    @{ Level = 4; Kind = "r"; Rel = "psm" }
)

# Verify every DAG package exists on disk before testing/staging.
$missingPkgs = @()
foreach ($item in $AusdDag) {
    $srcPath = Join-Path $GnoRoot ("$($item.Kind)\ausd\" + $item.Rel.Replace("/", "\"))
    if (-not (Test-Path (Join-Path $srcPath "gnomod.toml"))) {
        $missingPkgs += "gno.land/$($item.Kind)/ausd/$($item.Rel) (missing $srcPath\gnomod.toml)"
    }
}
if ($missingPkgs.Count -gt 0) {
    throw ("Required aUSD DAG packages are not present yet:`n" + ($missingPkgs -join "`n"))
}

function Invoke-Native {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$Arguments = @()
    )
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & $FilePath @Arguments 2>&1 | ForEach-Object { Write-Host ($_.ToString()) }
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPref
    }
    if ($code -ne 0) {
        throw ("{0} {1} failed with exit code {2}" -f $FilePath, ($Arguments -join " "), $code)
    }
}

if (-not $SkipTests) {
    Write-Host "=== [1/5] Pre-flight gno test ===" -ForegroundColor Cyan
    Push-Location $GnoRoot
    try {
        Invoke-Native -FilePath $GnoBin -Arguments @("test", "-v", "./p/ausd/...", "./r/ausd/...")
    } finally {
        Pop-Location
    }
} else {
    Write-Host "=== [1/5] Skipping pre-flight gno test (-SkipTests) ===" -ForegroundColor Yellow
}

Write-Host "=== [2/5] Staging Onyx workspace in $StageRoot ===" -ForegroundColor Cyan
if (Test-Path $StageRoot) {
    Remove-Item -Recurse -Force $StageRoot
}
New-Item -ItemType Directory -Force -Path $StageRoot | Out-Null
Write-Utf8NoBom -Path (Join-Path $StageRoot "gnowork.toml") -Content "# Staged Onyx deployment workspace for aUSD`n"

# 2a. Verbatim stdlib / ecosystem mirrors (p/nt/*, r/nt/grc20reg/v0, transitive p/onbloc, p/moul)
foreach ($mirrorRoot in @("p\nt", "r\nt", "p\onbloc", "p\moul")) {
    $srcRoot = Join-Path $GnoRoot $mirrorRoot
    if (Test-Path $srcRoot) {
        Get-ChildItem -Path $srcRoot -Recurse -Filter "gnomod.toml" | ForEach-Object {
            $pkgDir = $_.Directory.FullName
            $relDir = $pkgDir.Substring($GnoRoot.Length + 1)
            Copy-StageDir -SourceDir $pkgDir -DestDir (Join-Path $StageRoot $relDir)
        }
    }
}

# 2b. Live AstroOracle v2 + por_v2 mirrors under $OracleNamespace
foreach ($oracleRel in @(
    "p\astrooracle\types_v2",
    "p\astrooracle\verifier_v2",
    "p\astrooracle\ringbuf_v2",
    "p\astrooracle\gnoswap_twap",
    "r\astrooracle\oracle_v2",
    "r\astrooracle\por_v2"
)) {
    $src = Join-Path $GnoRoot $oracleRel
    if (Test-Path $src) {
        $kind = $oracleRel.Substring(0, 1)
        $leaf = Split-Path -Leaf $oracleRel
        Copy-StageDir `
            -SourceDir $src `
            -DestDir (Join-Path $StageRoot "$kind\$OracleNamespace\astrooracle\$leaf") `
            -Transform $RewriteAstroOracle
    }
}

# 2c. Stage aUSD Levels 1-4 with namespace rewrites
foreach ($item in $AusdDag) {
    $relWin = $item.Rel.Replace("/", "\")
    $src = Join-Path $GnoRoot "$($item.Kind)\ausd\$relWin"
    $dst = Join-Path $StageRoot "$($item.Kind)\$Namespace\$Prefix\$relWin"
    Copy-StageDir -SourceDir $src -DestDir $dst -Transform $RewriteAUSD
}

Write-Host "=== [3/5] Scanning staged aUSD files for unrewritten import paths ===" -ForegroundColor Cyan
$leakHits = @()
foreach ($scanDir in @(
    (Join-Path $StageRoot "p\$Namespace\$Prefix"),
    (Join-Path $StageRoot "r\$Namespace\$Prefix")
)) {
    if (Test-Path $scanDir) {
        Get-ChildItem -Path $scanDir -Recurse -File | ForEach-Object {
            $content = [System.IO.File]::ReadAllText($_.FullName, $Utf8NoBom)
            if ($content -match 'gno\.land/(p|r)/(ausd|astrooracle)/') {
                $leakHits += "$($_.FullName): matched $($Matches[0])"
            }
        }
    }
}
if ($leakHits.Count -gt 0) {
    throw ("Unrewritten import paths detected in staged aUSD sources:`n" + ($leakHits -join "`n"))
}

Write-Host "=== [4/5] Verifying staged import graph with gno list ./... ===" -ForegroundColor Cyan
Push-Location $StageRoot
try {
    Invoke-Native -FilePath $GnoBin -Arguments @("list", "./...")
} finally {
    Pop-Location
}

if ($StageOnly) {
    Write-Host "StageOnly complete. Staged workspace verified at: $StageRoot" -ForegroundColor Green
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
    $subCount = if ($TxArgs.Count -ge 2 -and $TxArgs[0] -eq "maketx") { 2 } else { 0 }
    $extraFlags = @()
    if ($HomeDir) { $extraFlags += "-home=$HomeDir" }
    if ($InsecurePasswordStdin) { $extraFlags += "-insecure-password-stdin" }
    if ($subCount -gt 0) {
        $tail = if ($TxArgs.Count -gt $subCount) { $TxArgs[$subCount..($TxArgs.Count - 1)] } else { @() }
        $fullArgs = $TxArgs[0..($subCount - 1)] + $extraFlags + $tail
    } else {
        $fullArgs = $extraFlags + $TxArgs
    }

    $maxAttempts = 6
    $transientRegex = 'unexpected node|GetBlockNode|invalid sequence|timeout|deadline exceeded|unable to send request|dial tcp|EOF|502|503|504|connection reset|i/o timeout'

    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            if ($InsecurePasswordStdin) {
                $gnokeyExe = (Get-Command $GnokeyBin -CommandType Application | Select-Object -First 1).Source
                if (-not $gnokeyExe) { $gnokeyExe = $GnokeyBin }
                $psi = [System.Diagnostics.ProcessStartInfo]::new($gnokeyExe)
                $escapedArgs = foreach ($a in $fullArgs) {
                    '"' + ($a -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"'
                }
                $psi.Arguments = $escapedArgs -join " "
                $psi.UseShellExecute = $false
                $psi.RedirectStandardInput = $true
                $psi.RedirectStandardOutput = $true
                $psi.RedirectStandardError = $true
                $psi.StandardOutputEncoding = $Utf8NoBom
                $psi.StandardErrorEncoding = $Utf8NoBom
                $proc = [System.Diagnostics.Process]::Start($psi)
                $bytes = $Utf8NoBom.GetBytes($Password + "`n")
                $proc.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
                $proc.StandardInput.BaseStream.Flush()
                $proc.StandardInput.Close()
                $stdoutTask = $proc.StandardOutput.ReadToEndAsync()
                $stderrTask = $proc.StandardError.ReadToEndAsync()
                $proc.WaitForExit()
                $combined = ($stdoutTask.Result + "`n" + $stderrTask.Result).Trim()
                $out = if ($combined) { $combined -split "`r?`n" } else { @() }
                $exitCode = $proc.ExitCode
            } else {
                $out = & $GnokeyBin @fullArgs 2>&1
                $exitCode = $LASTEXITCODE
            }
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

function Query-RealmEval {
    param([string]$Expr)
    $cliExpr = $Expr.Replace('"', '\"')
    $qArgs = @("query", "-remote=$Remote", "-data=$cliExpr", "vm/qeval")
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
        $joined = ($out | Out-String)
        if ($exitCode -eq 0) { return $joined }
        if ($joined -match $transientRegex -and $attempt -lt $maxAttempts) {
            Start-Sleep -Seconds 3
            continue
        }
        throw "vm/qeval failed for ${Expr}: $joined"
    }
}

function Extract-QuotedString {
    param([string]$EvalOutput)
    if ($EvalOutput -match 'data:\s*\(?"((?:[^"\\]|\\.)*)"') {
        return [System.Text.RegularExpressions.Regex]::Unescape($Matches[1])
    }
    throw "Could not parse quoted string from qeval output: $EvalOutput"
}

function Extract-GnoAddress {
    param([string]$EvalOutput)
    if ($EvalOutput -match '(g1[a-z0-9]{38,})') {
        return $Matches[1]
    }
    throw "Could not parse g1 address from qeval output: $EvalOutput"
}

function Derive-GnoPkgAddress {
    param([string]$PkgPath)
    # Gno DerivePkgCryptoAddr: bech32("g", sha256("pkgPath:" + pkgPath)[:20])
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $bytes = $sha.ComputeHash($Utf8NoBom.GetBytes("pkgPath:$PkgPath"))[0..19]
    $charset = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
    $gen = @(0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3)
    $words = New-Object System.Collections.Generic.List[int]
    $acc = 0; $bits = 0
    foreach ($b in $bytes) {
        $acc = ($acc -shl 8) -bor $b
        $bits += 8
        while ($bits -ge 5) {
            $bits -= 5
            $words.Add(($acc -shr $bits) -band 31)
        }
    }
    if ($bits -gt 0) { $words.Add(($acc -shl (5 - $bits)) -band 31) }
    $hrp = "g"
    $chkVals = New-Object System.Collections.Generic.List[int]
    $chkVals.Add([int][char]$hrp -shr 5); $chkVals.Add(0); $chkVals.Add([int][char]$hrp -band 31)
    foreach ($w in $words) { $chkVals.Add($w) }
    for ($i = 0; $i -lt 6; $i++) { $chkVals.Add(0) }
    [uint32]$chk = 1
    foreach ($v in $chkVals) {
        $top = $chk -shr 25
        $chk = (($chk -band 0x1ffffff) -shl 5) -bxor [uint32]$v
        for ($i = 0; $i -lt 5; $i++) {
            if (($top -shr $i) -band 1) { $chk = $chk -bxor [uint32]$gen[$i] }
        }
    }
    $pm = $chk -bxor 1
    $sb = [System.Text.StringBuilder]::new("g1")
    foreach ($w in $words) { [void]$sb.Append($charset[$w]) }
    for ($i = 0; $i -lt 6; $i++) { [void]$sb.Append($charset[($pm -shr (5 * (5 - $i))) -band 31]) }
    return $sb.ToString()
}

$OraclePath = "gno.land/r/$OracleNamespace/astrooracle/oracle_v2"
$PorPath    = "gno.land/r/$OracleNamespace/astrooracle/por_v2"

# Pre-flight check that por_v2 is live on-chain before attempting Level 2 por_guard deploy.
$PorActive = Test-PkgDeployed -PkgPath $PorPath
if (-not $PorActive) {
    if ($AllowInert) {
        Write-Host "[INERT] $PorPath is parked inert on $ChainID; continuing addpkg submission (-AllowInert)." -ForegroundColor DarkYellow
    } else {
        throw "Pre-Flight Step 0 required: $PorPath is not active on $ChainID. Run scripts/deploy-por-v2-onyx.ps1 first."
    }
}

$simFlag = if ($SimulateOnly) { "only" } else { "test" }
Write-Host "=== [5/5] Deploying aUSD Levels 1-4 to $ChainID ($Remote) [simulate=$simFlag, allowInert=$AllowInert] ===" -ForegroundColor Cyan

$DeploymentRecords = New-Object System.Collections.Generic.List[object]
$AllActive = $true

foreach ($item in $AusdDag) {
    $pkgPath = "gno.land/$($item.Kind)/$Namespace/$Prefix/$($item.Rel)"
    $pkgDir  = Join-Path $StageRoot ("$($item.Kind)\$Namespace\$Prefix\" + $item.Rel.Replace("/", "\"))

    if (-not $SimulateOnly -and (Test-PkgDeployed -PkgPath $pkgPath)) {
        Write-Host "[SKIP] L$($item.Level) already active: $pkgPath" -ForegroundColor Yellow
        $DeploymentRecords.Add([ordered]@{
            pkgPath = $pkgPath; level = $item.Level; kind = $item.Kind; status = "active"; height = 0; txHash = ""; gasUsed = 0
        })
        continue
    }

    $addArgs = @(
        "maketx", "addpkg",
        "-pkgpath=$pkgPath",
        "-pkgdir=$pkgDir",
        "-chainid=$ChainID",
        "-remote=$Remote",
        "-gas-fee=$GasFee",
        "-gas-wanted=$GasWanted",
        "-simulate=$simFlag",
        "-broadcast"
    )
    if ($MaxDeposit) { $addArgs += "-max-deposit=$MaxDeposit" }
    $addArgs += @("--", $KeyName)

    Write-Host "[ADD]  L$($item.Level) $pkgPath" -ForegroundColor Green
    $txOut = ""
    if ($AllowInert) {
        try {
            $txOut = Invoke-GnoKeyTx -TxArgs $addArgs
        } catch {
            Write-Host "[BLOCKED BY INERT DEP] $pkgPath failed while upstream dependency is inert: $_" -ForegroundColor DarkYellow
            $AllActive = $false
            $DeploymentRecords.Add([ordered]@{
                pkgPath = $pkgPath; level = $item.Level; kind = $item.Kind; status = "blocked_by_inert_dep"; height = 0; txHash = ""; gasUsed = 0
            })
            break
        }
    } else {
        $txOut = Invoke-GnoKeyTx -TxArgs $addArgs
    }

    $txHeight = if ($txOut -match 'HEIGHT:\s*(\d+)') { [int64]$Matches[1] } else { 0 }
    $txHash   = if ($txOut -match 'TX HASH:\s*([^\r\n]+)') { $Matches[1].Trim() } else { "" }
    $txGas    = if ($txOut -match 'GAS USED:\s*(\d+)') { [int64]$Matches[1] } else { 0 }

    if (-not $SimulateOnly) {
        $waitSec = if ($AllowInert) { 15 } else { $EnableWaitSec }
        $deadline = (Get-Date).AddSeconds($waitSec)
        $activated = $false
        while ((Get-Date) -lt $deadline) {
            if (Test-PkgDeployed -PkgPath $pkgPath) {
                Write-Host "[ACTIVE] L$($item.Level) $pkgPath" -ForegroundColor Green
                $activated = $true
                break
            }
            Write-Host "[WAIT] Waiting for Onyx inert activation of $pkgPath ..." -ForegroundColor DarkYellow
            Start-Sleep -Seconds 5
        }
        if ($activated) {
            $DeploymentRecords.Add([ordered]@{
                pkgPath = $pkgPath; level = $item.Level; kind = $item.Kind; status = "active"; height = $txHeight; txHash = $txHash; gasUsed = $txGas
            })
        } elseif ($AllowInert) {
            Write-Host "[PARKED (inert)] L$($item.Level) $pkgPath (Height=$txHeight TX=$txHash Gas=$txGas)" -ForegroundColor Cyan
            $AllActive = $false
            $DeploymentRecords.Add([ordered]@{
                pkgPath = $pkgPath; level = $item.Level; kind = $item.Kind; status = "inert"; height = $txHeight; txHash = $txHash; gasUsed = $txGas
            })
        } else {
            throw "Timed out after ${EnableWaitSec}s waiting for inert activation of $pkgPath"
        }
    }
}

if ($SimulateOnly) {
    Write-Host "SimulateOnly complete (no on-chain state mutated)." -ForegroundColor Green
    exit 0
}

$AusdPath      = "gno.land/r/$Namespace/$Prefix/ausd"
$AdapterPath   = "gno.land/r/$Namespace/$Prefix/oracle_adapter"
$PorGuardPath  = "gno.land/r/$Namespace/$Prefix/por_guard"
$SPPath        = "gno.land/r/$Namespace/$Prefix/stability_pool"
$EnginePath    = "gno.land/r/$Namespace/$Prefix/cdp_engine"
$PSMPath       = "gno.land/r/$Namespace/$Prefix/psm"
$MockWethPath  = if (-not $SkipMocks) { "gno.land/r/$Namespace/$Prefix/mock_bridged/mock_weth" } else { "" }
$MockUsdcPath  = if (-not $SkipMocks) { "gno.land/r/$Namespace/$Prefix/mock_bridged/mock_ibcusdc" } else { "" }

$AusdAddr   = Derive-GnoPkgAddress $AusdPath
$SPAddr     = Derive-GnoPkgAddress $SPPath
$EngineAddr = Derive-GnoPkgAddress $EnginePath
$PSMAddr    = Derive-GnoPkgAddress $PSMPath

$AusdActive = Test-PkgDeployed -PkgPath $AusdPath
$WethActive = if ($MockWethPath) { Test-PkgDeployed -PkgPath $MockWethPath } else { $false }
$UsdcActive = if ($MockUsdcPath) { Test-PkgDeployed -PkgPath $MockUsdcPath } else { $false }

$AusdRegKey = if ($AusdActive) { Extract-QuotedString (Query-RealmEval "$AusdPath.GetRegistryKey()") } else { "" }
$WethRegKey = if ($MockWethPath -and $WethActive) { Extract-QuotedString (Query-RealmEval "$MockWethPath.GetRegistryKey()") } else { "" }
$UsdcRegKey = if ($MockUsdcPath -and $UsdcActive) { Extract-QuotedString (Query-RealmEval "$MockUsdcPath.GetRegistryKey()") } else { "" }

Write-Host "Derived realm addresses:" -ForegroundColor Cyan
Write-Host "  ausd           : $AusdAddr (reg: $AusdRegKey)"
Write-Host "  stability_pool : $SPAddr"
Write-Host "  cdp_engine     : $EngineAddr"
Write-Host "  psm            : $PSMAddr"

# Emit .env.onyx
$EnvPath = Join-Path $RepoRoot ".env.onyx"
$EnvContent = @"
# Generated by scripts/deploy-onyx.ps1
AUSD_CHAIN_ID=$ChainID
AUSD_GNO_RPC=$Remote
AUSD_NAMESPACE=$Namespace
AUSD_PREFIX=$Prefix
ASTROORACLE_NAMESPACE=$OracleNamespace
AUSD_SUBMISSION_STATUS=$(if ($AllActive) { "active" } else { "inert" })
AUSD_TOKEN_REALM=$AusdPath
AUSD_ADAPTER_REALM=$AdapterPath
AUSD_POR_GUARD_REALM=$PorGuardPath
AUSD_SP_REALM=$SPPath
AUSD_ENGINE_REALM=$EnginePath
AUSD_PSM_REALM=$PSMPath
AUSD_MOCK_WETH_REALM=$MockWethPath
AUSD_MOCK_IBCUSDC_REALM=$MockUsdcPath
AUSD_ORACLE_REALM=$OraclePath
AUSD_POR_REALM=$PorPath
AUSD_ENGINE_ADDR=$EngineAddr
AUSD_SP_ADDR=$SPAddr
AUSD_PSM_ADDR=$PSMAddr
AUSD_TOKEN_REG_KEY=$AusdRegKey
AUSD_WETH_REG_KEY=$WethRegKey
AUSD_IBCUSDC_REG_KEY=$UsdcRegKey
"@
Write-Utf8NoBom -Path $EnvPath -Content $EnvContent
Write-Host "Wrote $EnvPath" -ForegroundColor Green

# Emit web/public/deployment-onyx.json
$DeployJsonPath = Join-Path $RepoRoot "web\public\deployment-onyx.json"
$DeployManifest = [ordered]@{
    chainId          = $ChainID
    rpcUrl           = $Remote
    gnowebUrl        = $GnoWebUrl
    namespace        = $Namespace
    prefix           = $Prefix
    oracleNamespace  = $OracleNamespace
    submissionStatus = if ($AllActive) { "active" } else { "inert" }
    deployedAtUtc    = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    realms           = [ordered]@{
        oracleV2      = $OraclePath
        porV2         = $PorPath
        ausd          = $AusdPath
        oracleAdapter = $AdapterPath
        porGuard      = $PorGuardPath
        stabilityPool = $SPPath
        cdpEngine     = $EnginePath
        psm           = $PSMPath
        mockWeth      = $MockWethPath
        mockIbcUsdc   = $MockUsdcPath
    }
    addresses        = [ordered]@{
        ausd          = $AusdAddr
        stabilityPool = $SPAddr
        cdpEngine     = $EngineAddr
        psm           = $PSMAddr
    }
    registryKeys     = [ordered]@{
        ausd    = $AusdRegKey
        weth    = $WethRegKey
        ibcUsdc = $UsdcRegKey
    }
    packages         = $DeploymentRecords
}
Write-Utf8NoBom -Path $DeployJsonPath -Content (($DeployManifest | ConvertTo-Json -Depth 6) + "`n")
Write-Host "Wrote $DeployJsonPath" -ForegroundColor Green

if ($Bootstrap) {
    if (-not $AllActive) {
        Write-Host "[SKIP BOOTSTRAP] Some packages are still parked inert waiting for Onyx m_enable_pkg. Re-run with -Bootstrap once active." -ForegroundColor DarkYellow
        exit 0
    }
    Write-Host "=== Bootstrapping aUSD realms, branches ('ugnot', 'weth'), and PSM ('ibcUSDC') ===" -ForegroundColor Cyan

    function Invoke-RealmCall {
        param(
            [string]$PkgPath,
            [string]$Func,
            [string[]]$CallArgs
        )
        $callCmd = @("maketx", "call", "-pkgpath=$PkgPath", "-func=$Func")
        foreach ($ca in $CallArgs) { $callCmd += "-args=$ca" }
        $callCmd += @(
            "-chainid=$ChainID",
            "-remote=$Remote",
            "-gas-fee=$GasFee",
            "-gas-wanted=$GasWanted",
            "-simulate=test",
            "-broadcast"
        )
        if ($MaxDeposit) { $callCmd += "-max-deposit=$MaxDeposit" }
        $callCmd += @("--", $KeyName)

        Write-Host "[CALL] $PkgPath.$Func($($CallArgs -join ', '))" -ForegroundColor Green
        $null = Invoke-GnoKeyTx -TxArgs $callCmd
    }

    # Resolve deployer address (for protocol reserve)
    if ($Namespace -match '^(g1[a-z0-9]{38,})$') {
        $DeployerAddr = $Matches[1]
    } else {
        $listArgs = @("list")
        if ($HomeDir) { $listArgs = @("-home=$HomeDir") + $listArgs }
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            $listOut = (& $GnokeyBin @listArgs 2>&1) | Out-String
        } finally {
            $ErrorActionPreference = $prevPref
        }
        if ($listOut -match ("$([regex]::Escape($KeyName))[^\r\n]*?(g1[a-z0-9]{38,})")) {
            $DeployerAddr = $Matches[1]
        } else {
            throw "Could not resolve g1 address for key '$KeyName' from gnokey list."
        }
    }

    # 1. Authorize cdp_engine & psm as aUSD minters (idempotent)
    foreach ($minter in @($EngineAddr, $PSMAddr)) {
        $isMinterOut = Query-RealmEval "$AusdPath.IsMinter(`"$minter`")"
        if ($isMinterOut -notmatch '\(true\s+bool\)') {
            Invoke-RealmCall -PkgPath $AusdPath -Func "SetMinter" -CallArgs @($minter, "true")
        } else {
            Write-Host "[SKIP] Already authorized minter: $minter" -ForegroundColor Yellow
        }
    }

    # 2. Wire stability_pool -> cdp_engine & protocol reserve (idempotent)
    $spEngineOut = Query-RealmEval "$SPPath.EngineAddress()"
    if ($spEngineOut -notmatch [regex]::Escape($EngineAddr)) {
        Invoke-RealmCall -PkgPath $SPPath -Func "SetEngineAddress" -CallArgs @($EngineAddr)
    } else {
        Write-Host "[SKIP] stability_pool engine already set to $EngineAddr" -ForegroundColor Yellow
    }
    $spReserveOut = Query-RealmEval "$SPPath.ProtocolReserveAddress()"
    if ($spReserveOut -notmatch [regex]::Escape($DeployerAddr)) {
        Invoke-RealmCall -PkgPath $SPPath -Func "SetProtocolReserve" -CallArgs @($DeployerAddr)
    } else {
        Write-Host "[SKIP] stability_pool protocolReserve already set to $DeployerAddr" -ForegroundColor Yellow
    }

    # 3. Register isolated Stability Pools for "ugnot" & "weth" (exact stability_pool.RegisterPool signature)
    $hasUgnotSp = Query-RealmEval "$SPPath.HasPool(`"ugnot`")"
    if ($hasUgnotSp -notmatch '\(true\s+bool\)') {
        Invoke-RealmCall -PkgPath $SPPath -Func "RegisterPool" -CallArgs @("ugnot", "NATIVE_UGNOT", "", "6", "1000000")
    } else {
        Write-Host "[SKIP] stability_pool already registered: ugnot" -ForegroundColor Yellow
    }
    if ($WethRegKey) {
        $hasWethSp = Query-RealmEval "$SPPath.HasPool(`"weth`")"
        if ($hasWethSp -notmatch '\(true\s+bool\)') {
            Invoke-RealmCall -PkgPath $SPPath -Func "RegisterPool" -CallArgs @("weth", "BRIDGED_GRC20", $WethRegKey, "8", "1000000")
        } else {
            Write-Host "[SKIP] stability_pool already registered: weth" -ForegroundColor Yellow
        }
    }

    # 4. Configure oracle_adapter feed policies (300s testnet maxAge, 0 override -> oracle_v2 dynamic dev, 3600s safe mode)
    # Exact signature: oracle_adapter.ConfigureFeed(cur, feedID, maxAgeSec, maxDevOverrideBps, safeModeStaleSec)
    foreach ($feed in @("GNOT/USD", "ETH/USD", "USDC/USD", "ATOM/USD")) {
        Invoke-RealmCall -PkgPath $AdapterPath -Func "ConfigureFeed" -CallArgs @($feed, "300", "0", "3600")
    }

    # 5. Register "ugnot" & "weth" branches on cdp_engine
    # NOTE (Milestone 2B alignment): gnokey maketx call passes scalar arguments; cdp_engine must expose
    # RegisterBranchParams (or flat scalar args matching types.DefaultUgnotBranchConfig / DefaultWethBranchConfig).
    $existingBranchesOut = Query-RealmEval "$EnginePath.ExportBranchesJSON()"
    if ($existingBranchesOut -notmatch '"ugnot"') {
        Invoke-RealmCall -PkgPath $EnginePath -Func "RegisterBranchParams" -CallArgs @(
            "ugnot", "NATIVE_UGNOT", "GNOT", "", "6", "GNOT/USD", "",
            "15000", "18000", "11500", "2000000", "500000",
            "500", "50", "50", "5000", "604800", "500000000000", "21600", "50", "500"
        )
    } else {
        Write-Host "[SKIP] cdp_engine branch already registered: ugnot" -ForegroundColor Yellow
    }
    if ($WethRegKey -and $existingBranchesOut -notmatch '"weth"') {
        Invoke-RealmCall -PkgPath $EnginePath -Func "RegisterBranchParams" -CallArgs @(
            "weth", "BRIDGED_GRC20", "wETH", $WethRegKey, "8", "ETH/USD", "WETH_BRIDGE",
            "12500", "15000", "11000", "10000000", "1000000",
            "450", "50", "50", "5000", "604800", "500000000000", "21600", "50", "500"
        )
        Invoke-RealmCall -PkgPath $EnginePath -Func "SetBranchMintVelocityCap" -CallArgs @("weth", "50000000000")
    } elseif ($WethRegKey) {
        Write-Host "[SKIP] cdp_engine branch already registered: weth" -ForegroundColor Yellow
    }

    # 6. Configure Capped PSM "ibcUSDC" asset (minFeedUsd8=$0.985, 0.10% in/out, 250k hard cap, 25% supply cap)
    # NOTE (Milestone 2B alignment): psm must expose ConfigureAssetParams (scalar wrapper over types.PSMConfig).
    if ($UsdcRegKey) {
        $existingPsmOut = Query-RealmEval "$PSMPath.ExportPSMJSON()"
        if ($existingPsmOut -notmatch '"ibcUSDC"') {
            Invoke-RealmCall -PkgPath $PSMPath -Func "ConfigureAssetParams" -CallArgs @(
                "ibcUSDC", $UsdcRegKey, "6", "USDC/USD", "IBCUSDC_BRIDGE",
                "98500000", "10", "10", "250000000000", "2500"
            )
            Invoke-RealmCall -PkgPath $PSMPath -Func "SetAssetMintVelocityCap" -CallArgs @("ibcUSDC", "25000000000")
        } else {
            Write-Host "[SKIP] psm asset already configured: ibcUSDC" -ForegroundColor Yellow
        }
    }

    # 7. Post-bootstrap CheckInvariants() across stability_pool, cdp_engine, psm
    Write-Host "=== Verifying CheckInvariants() & InterestSyncer ===" -ForegroundColor Cyan
    $hasSyncerOut = Query-RealmEval "$SPPath.HasInterestSyncer()"
    if ($hasSyncerOut -notmatch '\(true\s+bool\)') {
        throw "HasInterestSyncer() expected true on ${SPPath}: $hasSyncerOut"
    }
    Write-Host "[OK]   $SPPath.HasInterestSyncer() == true" -ForegroundColor Green
    foreach ($invRealm in @($SPPath, $EnginePath, $PSMPath)) {
        $invOut = Query-RealmEval "$invRealm.CheckInvariants()"
        if ($invOut -notmatch '(\(nil|\(undefined\))') {
            throw "CheckInvariants() failed on ${invRealm}: $invOut"
        }
        Write-Host "[OK]   $invRealm.CheckInvariants() == nil" -ForegroundColor Green
    }

    Write-Host "Bootstrap completed successfully." -ForegroundColor Green
}
