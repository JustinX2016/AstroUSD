<#
.SYNOPSIS
    Stages, tests, simulates, and deploys the 9 core aUSD packages & realms to Gno.land Mainnet (gnoland-1).
.DESCRIPTION
    1. Runs pre-flight `gno test -v ./p/ausd/... ./r/ausd/...` (unless -SkipTests).
    2. Stages the 9 core aUSD packages (L1 -> L4, skipping mock_weth and mock_ibcusdc) into
       build/gnoland-1-<Prefix>/gno with namespace rewrites (UTF-8 no BOM):
       - aUSD packages & realms -> gno.land/<p|r>/<Namespace>/<Prefix>/<pkg>
       - Live AstroOracle v2 + por_v2 mirrors -> gno.land/<p|r>/<OracleNamespace>/astrooracle/<pkg>
       - Standard library mirrors preserved for offline `gno list ./...`
    3. Patches ONLY the staged `r/<Namespace>/<Prefix>/ausd/ausd.gno` token metadata to
       `$TokenName` / `$TokenSymbol` (default: "Astro USD Beta" / "aUSDb") without modifying repo source.
    4. Asserts zero unrewritten gno.land/(p|r)/(ausd|astrooracle)/ paths remain and runs `gno list ./...`.
    5. Unless -StageOnly:
       - Checks `oracle_v2` and `por_v2` under `$OracleNamespace` are active on-chain.
       - Supports -SimulateFirstOnly (dry-run simulation of L1 fp package only) or full DAG addpkg broadcast
         with inert handling (`PARKED (inert)` when HEIGHT > 0 and TX HASH != "").
       - Writes `.env.mainnet` (gitignored) and `web/public/deployment-mainnet.json`.
#>
[CmdletBinding()]
param(
    [string]$Namespace = "nym-astro000",
    [string]$Prefix = "astrousd_beta",
    [string]$OracleNamespace = "nym-astro000",
    [string]$TokenName = "Astro USD Beta",
    [string]$TokenSymbol = "aUSDb",

    [string]$KeyName,
    [string]$Password,
    [string]$PasswordFile,
    [switch]$InsecurePasswordStdin,
    [string]$HomeDir,

    [string]$ChainID = "gnoland-1",
    [string]$Remote = "https://rpc.gno.land:443",
    [string]$GnoWebUrl = "https://gno.land",
    [string]$AggregatorUrl = "https://www.astroteam.site/api/mainnet/pull",
    [string]$MaxDeposit = "100000000ugnot",
    [string]$CallGasWanted = "60000000",
    [string]$CallGasFee = "200000ugnot",
    [string]$GnokeyBin = "gnokey",
    [string]$GnoBin = "gno",

    [switch]$SkipTests,
    [switch]$StageOnly,
    [switch]$SimulateFirstOnly,
    [switch]$Bootstrap,
    [switch]$BootstrapOnly,
    [bool]$AllowInert = $true,
    [string[]]$Only = @()
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$Namespace = $Namespace.Trim().Trim('/')
$Prefix = $Prefix.Trim().Trim('/')
$OracleNamespace = $OracleNamespace.Trim().Trim('/')

if ($Namespace -notmatch '^[a-z0-9][a-z0-9_-]{1,63}$') { throw "Invalid -Namespace '$Namespace'" }
if ($Prefix -notmatch '^[a-z][a-z0-9_]{0,31}$') { throw "Invalid -Prefix '$Prefix'" }
if ($OracleNamespace -notmatch '^[a-z0-9][a-z0-9_-]{1,63}$') { throw "Invalid -OracleNamespace '$OracleNamespace'" }
if ([string]::IsNullOrWhiteSpace($TokenName)) { throw "-TokenName must not be empty" }
if ($TokenSymbol -notmatch '^[A-Za-z0-9_-]{1,11}$') { throw "Invalid -TokenSymbol '$TokenSymbol' (must match [A-Za-z0-9_-]{1,11})" }

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$GnoRoot = Join-Path $RepoRoot "gno"
$StageRoot = Join-Path $RepoRoot "build\gnoland-1-$Prefix\gno"
$Utf8NoBom = [System.Text.UTF8Encoding]::new($false)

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

# Strict 9-package mainnet DAG (NO mock_weth, NO mock_ibcusdc)
$AusdDag = @(
    # Level 1: Pure stateless packages
    @{ Level = 1; Kind = "p"; Rel = "fp";             GasWanted = "120000000"; GasFee = "200000ugnot" },
    @{ Level = 1; Kind = "p"; Rel = "types";          GasWanted = "120000000"; GasFee = "200000ugnot" },
    @{ Level = 1; Kind = "p"; Rel = "math";           GasWanted = "120000000"; GasFee = "200000ugnot" },
    # Level 2: Core token, oracle/PoR adapters
    @{ Level = 2; Kind = "r"; Rel = "ausd";           GasWanted = "120000000"; GasFee = "200000ugnot" },
    @{ Level = 2; Kind = "r"; Rel = "oracle_adapter"; GasWanted = "120000000"; GasFee = "200000ugnot" },
    @{ Level = 2; Kind = "r"; Rel = "por_guard";      GasWanted = "120000000"; GasFee = "200000ugnot" },
    # Level 3: Isolated per-branch Stability Pool
    @{ Level = 3; Kind = "r"; Rel = "stability_pool"; GasWanted = "200000000"; GasFee = "300000ugnot" },
    # Level 4: Orchestration realms
    @{ Level = 4; Kind = "r"; Rel = "cdp_engine";     GasWanted = "350000000"; GasFee = "500000ugnot" },
    @{ Level = 4; Kind = "r"; Rel = "psm";            GasWanted = "200000000"; GasFee = "300000ugnot" }
)

$missingPkgs = @()
foreach ($item in $AusdDag) {
    $srcPath = Join-Path $GnoRoot ("$($item.Kind)\ausd\" + $item.Rel.Replace("/", "\"))
    if (-not (Test-Path (Join-Path $srcPath "gnomod.toml"))) {
        $missingPkgs += "gno.land/$($item.Kind)/ausd/$($item.Rel) (missing $srcPath\gnomod.toml)"
    }
}
if ($missingPkgs.Count -gt 0) {
    throw ("Required aUSD DAG packages are not present:`n" + ($missingPkgs -join "`n"))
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

if (-not $BootstrapOnly) {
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

    Write-Host "=== [2/5] Staging gnoland-1 workspace in $StageRoot ===" -ForegroundColor Cyan
    if (Test-Path $StageRoot) {
        Remove-Item -Recurse -Force $StageRoot
    }
    New-Item -ItemType Directory -Force -Path $StageRoot | Out-Null
    Write-Utf8NoBom -Path (Join-Path $StageRoot "gnowork.toml") -Content "# Staged gnoland-1 deployment workspace for aUSD ($Namespace/$Prefix)`n"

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

    # 2c. Stage 9 core aUSD packages & realms with namespace rewrites
    foreach ($item in $AusdDag) {
        $relWin = $item.Rel.Replace("/", "\")
        $src = Join-Path $GnoRoot "$($item.Kind)\ausd\$relWin"
        $dst = Join-Path $StageRoot "$($item.Kind)\$Namespace\$Prefix\$relWin"
        Copy-StageDir -SourceDir $src -DestDir $dst -Transform $RewriteAUSD
    }

    # 2d. Patch staged ausd.gno token metadata ("Astro USD" / "aUSD" -> $TokenName / $TokenSymbol)
    $stagedAusdGno = Join-Path $StageRoot "r\$Namespace\$Prefix\ausd\ausd.gno"
    if (-not (Test-Path $stagedAusdGno)) {
        throw "Staged ausd.gno not found at $stagedAusdGno"
    }
    $ausdSrcText = [System.IO.File]::ReadAllText($stagedAusdGno, $Utf8NoBom)
    $targetCall = 'grc20.NewToken("Astro USD", "aUSD", 6, seqid.ID(0), cur)'
    $replacementCall = ('grc20.NewToken("{0}", "{1}", 6, seqid.ID(0), cur)' -f $TokenName, $TokenSymbol)
    $patchedAusdText = $ausdSrcText.Replace($targetCall, $replacementCall)
    if ($patchedAusdText -eq $ausdSrcText) {
        throw "Failed to patch staged ausd.gno token metadata (expected exact string: $targetCall)"
    }
    Write-Utf8NoBom -Path $stagedAusdGno -Content $patchedAusdText
    Write-Host ("    Patched staged ausd.gno: {0}" -f $replacementCall) -ForegroundColor Green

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
} else {
    Write-Host "=== Skipping staging & tests (-BootstrapOnly) ===" -ForegroundColor Cyan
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
    param(
        [string[]]$TxArgs,
        [bool]$IsSimOnly = $false
    )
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
    $transientRegex = 'unexpected node|GetBlockNode|invalid sequence|timeout|deadline exceeded|unable to send request|dial tcp|EOF|502|503|504|connection reset|i/o timeout|429'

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
            if (-not $IsSimOnly) { Start-Sleep -Seconds 3 }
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
    $transientRegex = 'unexpected node|GetBlockNode|timeout|deadline exceeded|unable to send request|dial tcp|EOF|502|503|504|connection reset|i/o timeout|429'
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
    $transientRegex = 'unexpected node|GetBlockNode|timeout|deadline exceeded|unable to send request|dial tcp|EOF|502|503|504|connection reset|i/o timeout|429'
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

# Pre-flight: confirm oracle_v2 and por_v2 are active on gnoland-1
foreach ($depRealm in @($OraclePath, $PorPath)) {
    if (-not (Test-PkgDeployed -PkgPath $depRealm)) {
        throw "Required active AstroOracle dependency not found on ${ChainID}: $depRealm"
    }
    Write-Host "[OK]   Active upstream dependency: $depRealm" -ForegroundColor Green
}

if ($SimulateFirstOnly) {
    $first = $AusdDag[0]
    $pkgPath = "gno.land/$($first.Kind)/$Namespace/$Prefix/$($first.Rel)"
    $pkgDir  = Join-Path $StageRoot ("$($first.Kind)\$Namespace\$Prefix\" + $first.Rel.Replace("/", "\"))
    Write-Host "=== [5/5] Simulating L1 ($pkgPath) on $ChainID ($Remote) [-simulate=only] ===" -ForegroundColor Cyan
    $simArgs = @(
        "maketx", "addpkg",
        "-pkgpath=$pkgPath",
        "-pkgdir=$pkgDir",
        "-chainid=$ChainID",
        "-remote=$Remote",
        "-gas-fee=$($first.GasFee)",
        "-gas-wanted=$($first.GasWanted)",
        "-max-deposit=$MaxDeposit",
        "-simulate=only",
        "--", $KeyName
    )
    $null = Invoke-GnoKeyTx -TxArgs $simArgs -IsSimOnly:$true
    Write-Host "SimulateFirstOnly passed cleanly for $pkgPath." -ForegroundColor Green
    exit 0
}

$OnlySet = New-Object 'System.Collections.Generic.HashSet[string]'
foreach ($o in $Only) {
    foreach ($part in ($o -split ',')) {
        $trimmed = $part.Trim()
        if ($trimmed) { [void]$OnlySet.Add($trimmed) }
    }
}

$ExistingManifestPath = Join-Path $RepoRoot "web\public\deployment-mainnet.json"
$ExistingRecords = @{}
$PrevManifest = $null
if (Test-Path $ExistingManifestPath) {
    $PrevManifest = ([System.IO.File]::ReadAllText($ExistingManifestPath, $Utf8NoBom)) | ConvertFrom-Json
    if ($PrevManifest -and $PrevManifest.packages) {
        foreach ($rec in $PrevManifest.packages) {
            if ($rec.pkgPath) { $ExistingRecords[$rec.pkgPath] = $rec }
        }
    }
}

$DeploymentRecords = New-Object System.Collections.Generic.List[object]
$AllActive = $true

if ($BootstrapOnly) {
    Write-Host "=== [5/5] Verifying all 9 core aUSD packages are active on $ChainID ($Remote) ===" -ForegroundColor Cyan
    foreach ($item in $AusdDag) {
        $pkgPath = "gno.land/$($item.Kind)/$Namespace/$Prefix/$($item.Rel)"
        if (-not (Test-PkgDeployed -PkgPath $pkgPath)) {
            throw "Required package is not yet active on ${ChainID}: $pkgPath"
        }
        Write-Host "[ACTIVE] L$($item.Level) $pkgPath" -ForegroundColor Green
        $prevRec = if ($ExistingRecords.ContainsKey($pkgPath)) { $ExistingRecords[$pkgPath] } else { $null }
        $DeploymentRecords.Add([ordered]@{
            pkgPath = $pkgPath
            level   = $item.Level
            kind    = $item.Kind
            status  = "active"
            height  = if ($prevRec) { $prevRec.height } else { 0 }
            txHash  = if ($prevRec) { $prevRec.txHash } else { "" }
            gasUsed = if ($prevRec) { $prevRec.gasUsed } else { 0 }
            gasFee  = if ($prevRec -and $prevRec.gasFee) { $prevRec.gasFee } else { $item.GasFee }
        })
    }
} else {
    Write-Host "=== [5/5] Deploying 9 core aUSD packages (L1 -> L4) to $ChainID ($Remote) [allowInert=$AllowInert, only=$($OnlySet -join ',')] ===" -ForegroundColor Cyan

    foreach ($item in $AusdDag) {
        $pkgPath = "gno.land/$($item.Kind)/$Namespace/$Prefix/$($item.Rel)"
        $pkgDir  = Join-Path $StageRoot ("$($item.Kind)\$Namespace\$Prefix\" + $item.Rel.Replace("/", "\"))

        if ($OnlySet.Count -gt 0 -and -not $OnlySet.Contains($item.Rel)) {
            if ($ExistingRecords.ContainsKey($pkgPath)) {
                $prevRec = $ExistingRecords[$pkgPath]
                if ($prevRec.status -ne "active") { $AllActive = $false }
                $DeploymentRecords.Add([ordered]@{
                    pkgPath = $pkgPath; level = $item.Level; kind = $item.Kind; status = $prevRec.status; height = $prevRec.height; txHash = $prevRec.txHash; gasUsed = $prevRec.gasUsed; gasFee = $prevRec.gasFee
                })
                Write-Host "[KEEP] L$($item.Level) preserved existing record: $pkgPath (status=$($prevRec.status), height=$($prevRec.height))" -ForegroundColor DarkGray
            } else {
                Write-Host "[SKIP] L$($item.Level) excluded by -Only (no prior record): $pkgPath" -ForegroundColor DarkGray
            }
            continue
        }

        if (Test-PkgDeployed -PkgPath $pkgPath) {
            Write-Host "[SKIP] L$($item.Level) already active: $pkgPath" -ForegroundColor Yellow
            $prevRec = if ($ExistingRecords.ContainsKey($pkgPath)) { $ExistingRecords[$pkgPath] } else { $null }
            $DeploymentRecords.Add([ordered]@{
                pkgPath = $pkgPath
                level   = $item.Level
                kind    = $item.Kind
                status  = "active"
                height  = if ($prevRec) { $prevRec.height } else { 0 }
                txHash  = if ($prevRec) { $prevRec.txHash } else { "" }
                gasUsed = if ($prevRec) { $prevRec.gasUsed } else { 0 }
                gasFee  = if ($prevRec -and $prevRec.gasFee) { $prevRec.gasFee } else { $item.GasFee }
            })
            continue
        }

        $addArgs = @(
            "maketx", "addpkg",
            "-pkgpath=$pkgPath",
            "-pkgdir=$pkgDir",
            "-chainid=$ChainID",
            "-remote=$Remote",
            "-gas-fee=$($item.GasFee)",
            "-gas-wanted=$($item.GasWanted)",
            "-simulate=test",
            "-broadcast"
        )
        if ($MaxDeposit) { $addArgs += "-max-deposit=$MaxDeposit" }
        $addArgs += @("--", $KeyName)

        Write-Host "[ADD]  L$($item.Level) $pkgPath (gas-wanted=$($item.GasWanted), gas-fee=$($item.GasFee))" -ForegroundColor Green
        $txOut = Invoke-GnoKeyTx -TxArgs $addArgs -IsSimOnly:$false

        $txHeight = if ($txOut -match 'HEIGHT:\s*(\d+)') { [int64]$Matches[1] } else { 0 }
        $txHash   = if ($txOut -match 'TX HASH:\s*([^\r\n]+)') { $Matches[1].Trim() } else { "" }
        $txGas    = if ($txOut -match 'GAS USED:\s*(\d+)') { [int64]$Matches[1] } else { 0 }

        if ($txHeight -le 0 -or [string]::IsNullOrWhiteSpace($txHash)) {
            throw "Transaction did not return valid HEIGHT (>0) and TX HASH for $pkgPath"
        }

        Start-Sleep -Seconds 5
        if (Test-PkgDeployed -PkgPath $pkgPath) {
            Write-Host "[ACTIVE] L$($item.Level) $pkgPath (Height=$txHeight TX=$txHash Gas=$txGas)" -ForegroundColor Green
            $DeploymentRecords.Add([ordered]@{
                pkgPath = $pkgPath; level = $item.Level; kind = $item.Kind; status = "active"; height = $txHeight; txHash = $txHash; gasUsed = $txGas; gasFee = $item.GasFee
            })
        } elseif ($AllowInert) {
            Write-Host "[PARKED (inert)] L$($item.Level) $pkgPath (Height=$txHeight TX=$txHash Gas=$txGas)" -ForegroundColor Cyan
            $AllActive = $false
            $DeploymentRecords.Add([ordered]@{
                pkgPath = $pkgPath; level = $item.Level; kind = $item.Kind; status = "inert"; height = $txHeight; txHash = $txHash; gasUsed = $txGas; gasFee = $item.GasFee
            })
        } else {
            throw "Package $pkgPath remained inert after submission and -AllowInert is false."
        }
    }
}

$AusdPath     = "gno.land/r/$Namespace/$Prefix/ausd"
$AdapterPath  = "gno.land/r/$Namespace/$Prefix/oracle_adapter"
$PorGuardPath = "gno.land/r/$Namespace/$Prefix/por_guard"
$SPPath       = "gno.land/r/$Namespace/$Prefix/stability_pool"
$EnginePath   = "gno.land/r/$Namespace/$Prefix/cdp_engine"
$PSMPath      = "gno.land/r/$Namespace/$Prefix/psm"

$AusdAddr   = Derive-GnoPkgAddress $AusdPath
$SPAddr     = Derive-GnoPkgAddress $SPPath
$EngineAddr = Derive-GnoPkgAddress $EnginePath
$PSMAddr    = Derive-GnoPkgAddress $PSMPath

$AusdActive = Test-PkgDeployed -PkgPath $AusdPath
$AusdRegKey = if ($AusdActive) { Extract-QuotedString (Query-RealmEval "$AusdPath.GetRegistryKey()") } else { "$AusdPath.$TokenSymbol" }

Write-Host "Derived realm addresses:" -ForegroundColor Cyan
Write-Host "  ausd           : $AusdAddr (reg: $AusdRegKey)"
Write-Host "  stability_pool : $SPAddr"
Write-Host "  cdp_engine     : $EngineAddr"
Write-Host "  psm            : $PSMAddr"

$BootstrappedAtUtc = if ($PrevManifest -and $PrevManifest.PSObject.Properties["bootstrappedAtUtc"]) { $PrevManifest.bootstrappedAtUtc } else { "" }

if ($Bootstrap -or $BootstrapOnly) {
    if (-not $AllActive) {
        Write-Host "[SKIP BOOTSTRAP] Some packages are still parked inert waiting for GPAS enable. Re-run with -BootstrapOnly once active." -ForegroundColor DarkYellow
    } else {
        Write-Host "=== Bootstrapping mainnet aUSD realms & native 'ugnot' branch on $ChainID ===" -ForegroundColor Cyan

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
                "-gas-fee=$CallGasFee",
                "-gas-wanted=$CallGasWanted",
                "-simulate=test",
                "-broadcast"
            )
            if ($MaxDeposit) { $callCmd += "-max-deposit=$MaxDeposit" }
            $callCmd += @("--", $KeyName)

            Write-Host "[CALL] $PkgPath.$Func($($CallArgs -join ', '))" -ForegroundColor Green
            $null = Invoke-GnoKeyTx -TxArgs $callCmd -IsSimOnly:$false
        }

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
        Write-Host "Deployer address: $DeployerAddr" -ForegroundColor Cyan

        # 1. Authorize cdp_engine & psm as aUSDb minters (idempotent)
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

        # 3. Register isolated Stability Pool for native "ugnot" (no mocks on mainnet)
        $hasUgnotSp = Query-RealmEval "$SPPath.HasPool(`"ugnot`")"
        if ($hasUgnotSp -notmatch '\(true\s+bool\)') {
            Invoke-RealmCall -PkgPath $SPPath -Func "RegisterPool" -CallArgs @("ugnot", "NATIVE_UGNOT", "", "6", "1000000")
        } else {
            Write-Host "[SKIP] stability_pool already registered: ugnot" -ForegroundColor Yellow
        }

        # 4. Configure oracle_adapter feed policies (300s maxAge, 0 override -> oracle_v2 dynamic dev, 3600s safe mode)
        foreach ($feed in @("GNOT/USD", "ETH/USD", "USDC/USD", "ATOM/USD")) {
            $polOut = Query-RealmEval "$AdapterPath.Policy(`"$feed`")"
            if ($polOut -match '\(300\s+int64\)') {
                Write-Host "[SKIP] oracle_adapter policy already configured: $feed" -ForegroundColor Yellow
            } else {
                Invoke-RealmCall -PkgPath $AdapterPath -Func "ConfigureFeed" -CallArgs @($feed, "300", "0", "3600")
            }
        }

        # 5. Register native "ugnot" branch on cdp_engine (also auto-wires stability_pool.SetInterestSyncer)
        $existingBranchesJson = Extract-QuotedString (Query-RealmEval "$EnginePath.ExportBranchesJSON()")
        if ($existingBranchesJson -notmatch '"ugnot"') {
            Invoke-RealmCall -PkgPath $EnginePath -Func "RegisterBranchParams" -CallArgs @(
                "ugnot", "NATIVE_UGNOT", "GNOT", "", "6", "GNOT/USD", "",
                "15000", "18000", "11500", "2000000", "500000",
                "500", "50", "50", "5000", "604800", "500000000000", "21600", "50", "500"
            )
        } else {
            Write-Host "[SKIP] cdp_engine branch already registered: ugnot" -ForegroundColor Yellow
        }

        # 6. Post-bootstrap verification
        $hasSyncerOut = Query-RealmEval "$SPPath.HasInterestSyncer()"
        if ($hasSyncerOut -notmatch '\(true\s+bool\)') {
            throw "Post-bootstrap check failed: $SPPath.HasInterestSyncer() returned: $hasSyncerOut"
        }
        $branchesAfterJson = Extract-QuotedString (Query-RealmEval "$EnginePath.ExportBranchesJSON()")
        if ($branchesAfterJson -notmatch '"ugnot"') {
            throw "Post-bootstrap check failed: $EnginePath.ExportBranchesJSON() missing ugnot: $branchesAfterJson"
        }
        foreach ($invRealm in @($EnginePath, $SPPath, $PSMPath)) {
            $invOut = Query-RealmEval "$invRealm.CheckInvariants()"
            if ($invOut -notmatch '\((undefined|nil|<nil>)\b') {
                throw "Post-bootstrap CheckInvariants() failed on ${invRealm}: $invOut"
            }
            Write-Host "[OK]   $invRealm.CheckInvariants() == nil" -ForegroundColor Green
        }
        Write-Host "[OK]   $SPPath.HasInterestSyncer() == true; ugnot branch active on $ChainID" -ForegroundColor Green
        $BootstrappedAtUtc = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    }
}

# Emit .env.mainnet (gitignored)
$EnvPath = Join-Path $RepoRoot ".env.mainnet"
$EnvContent = @"
# Generated by scripts/deploy-mainnet.ps1
AUSD_CHAIN_ID=$ChainID
AUSD_GNO_RPC=$Remote
AUSD_NAMESPACE=$Namespace
AUSD_PREFIX=$Prefix
ASTROORACLE_NAMESPACE=$OracleNamespace
ASTROORACLE_PULL_URL=$AggregatorUrl
AUSD_TOKEN_NAME=$TokenName
AUSD_TOKEN_SYMBOL=$TokenSymbol
AUSD_SUBMISSION_STATUS=$(if ($AllActive) { "active" } else { "inert" })
AUSD_TOKEN_REALM=$AusdPath
AUSD_ADAPTER_REALM=$AdapterPath
AUSD_POR_GUARD_REALM=$PorGuardPath
AUSD_SP_REALM=$SPPath
AUSD_ENGINE_REALM=$EnginePath
AUSD_PSM_REALM=$PSMPath
AUSD_ORACLE_REALM=$OraclePath
AUSD_POR_REALM=$PorPath
AUSD_ENGINE_ADDR=$EngineAddr
AUSD_SP_ADDR=$SPAddr
AUSD_PSM_ADDR=$PSMAddr
AUSD_TOKEN_REG_KEY=$AusdRegKey
"@
Write-Utf8NoBom -Path $EnvPath -Content $EnvContent
Write-Host "Wrote $EnvPath" -ForegroundColor Green

# Emit web/public/deployment-mainnet.json
$DeployJsonPath = Join-Path $RepoRoot "web\public\deployment-mainnet.json"
$DeployedAtUtc = if ($PrevManifest -and $PrevManifest.PSObject.Properties["deployedAtUtc"] -and $BootstrapOnly) {
    $PrevManifest.deployedAtUtc
} else {
    (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
}
$DeployManifest = [ordered]@{
    chainId          = $ChainID
    rpcUrl           = $Remote
    gnowebUrl        = $GnoWebUrl
    aggregatorUrl    = $AggregatorUrl
    namespace        = $Namespace
    prefix           = $Prefix
    oracleNamespace  = $OracleNamespace
    tokenName        = $TokenName
    tokenSymbol      = $TokenSymbol
    submissionStatus = if ($AllActive) { "active" } else { "inert" }
    deployedAtUtc    = $DeployedAtUtc
    bootstrappedAtUtc = $BootstrappedAtUtc
    realms           = [ordered]@{
        oracleV2      = $OraclePath
        porV2         = $PorPath
        ausd          = $AusdPath
        oracleAdapter = $AdapterPath
        porGuard      = $PorGuardPath
        stabilityPool = $SPPath
        cdpEngine     = $EnginePath
        psm           = $PSMPath
        mockWeth      = ""
        mockIbcUsdc   = ""
    }
    addresses        = [ordered]@{
        ausd          = $AusdAddr
        stabilityPool = $SPAddr
        cdpEngine     = $EngineAddr
        psm           = $PSMAddr
    }
    registryKeys     = [ordered]@{
        ausd = $AusdRegKey
    }
    branchParams     = [ordered]@{
        ugnot = [ordered]@{
            minDebtAusd       = "2000000"
            liqGasReserveAusd = "500000"
        }
    }
    packages         = $DeploymentRecords
}
Write-Utf8NoBom -Path $DeployJsonPath -Content (($DeployManifest | ConvertTo-Json -Depth 6) + "`n")
Write-Host "Wrote $DeployJsonPath" -ForegroundColor Green
