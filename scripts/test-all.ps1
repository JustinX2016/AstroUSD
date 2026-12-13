<#
.SYNOPSIS
    Unified local verification runner for all 4 aUSD stacks: Gno, Go off-chain, TypeScript SDK, and React Web dApp.
.DESCRIPTION
    Runs:
      1. Gno (`gno/`): `gno list ./...`, `gno test -v ./p/ausd/... ./r/ausd/...`, `gno lint`, zero-float & zero-BOM checks.
      2. Go (`offchain/`, CGO_ENABLED=0): zero external deps (`go list -m all`), `gofmt -l`, `go vet ./...`,
         `go test -v -count=1 ./...`, optional mathfuzz smoke (`-FuzzTime`), `go build ./...`.
      3. TypeScript SDK (`sdk/ts/`): zero runtime deps check, `npm run typecheck`, `npm test`.
      4. Web dApp (`web/`): `npx tsc --noEmit`, `npm run build`.
    Exits 0 iff every enabled stage succeeds.
#>
[CmdletBinding()]
param(
    [string]$GnoBin = "gno",
    [string]$FuzzTime = "3s",
    [switch]$SkipGno,
    [switch]$SkipGo,
    [switch]$SkipFuzz,
    [switch]$SkipSdk,
    [switch]$SkipWeb
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$results = New-Object System.Collections.Generic.List[object]

function Invoke-Native {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$Arguments = @(),
        [switch]$CaptureOutput
    )
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        if ($CaptureOutput) {
            $lines = @(& $FilePath @Arguments 2>&1 | ForEach-Object { $_.ToString() })
            $code = $LASTEXITCODE
            return [pscustomobject]@{ ExitCode = $code; Lines = $lines }
        }
        & $FilePath @Arguments 2>&1 | ForEach-Object { Write-Host ($_.ToString()) }
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPref
    }
    if ($code -ne 0) {
        throw ("{0} {1} exited {2}" -f $FilePath, ($Arguments -join " "), $code)
    }
}

function Invoke-Stage {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][scriptblock]$Body
    )
    Write-Host "`n============================================================" -ForegroundColor DarkCyan
    Write-Host "STAGE: $Name" -ForegroundColor Cyan
    Write-Host "============================================================" -ForegroundColor DarkCyan
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $ok = $true
    $errMsg = ""
    try {
        & $Body
    } catch {
        $ok = $false
        $errMsg = $_.Exception.Message
        Write-Host "[FAIL] ${Name}: $errMsg" -ForegroundColor Red
    }
    $sw.Stop()
    $results.Add([pscustomobject]@{
        Stage   = $Name
        Status  = if ($ok) { "PASS" } else { "FAIL" }
        Elapsed = "{0:N2}s" -f $sw.Elapsed.TotalSeconds
        Detail  = $errMsg
    })
    if ($ok) {
        Write-Host "[PASS] $Name ($("{0:N2}s" -f $sw.Elapsed.TotalSeconds))" -ForegroundColor Green
    }
}

# 1. Gno packages & realms
if (-not $SkipGno) {
    Invoke-Stage -Name "Gno (list / test / lint / zero-float / zero-BOM)" -Body {
        $gnoDir = Join-Path $RepoRoot "gno"
        if (-not (Test-Path (Join-Path $gnoDir "gnowork.toml"))) {
            throw "gno/gnowork.toml missing — run scripts/sync-deps.ps1 first"
        }

        # Zero BOM & zero float32/float64 in aUSD production code
        $ausdDirs = @((Join-Path $gnoDir "p\ausd"), (Join-Path $gnoDir "r\ausd")) | Where-Object { Test-Path $_ }
        foreach ($dir in $ausdDirs) {
            Get-ChildItem -Path $dir -Recurse -File -Filter "*.gno" | ForEach-Object {
                $bytes = [System.IO.File]::ReadAllBytes($_.FullName)
                if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
                    throw "UTF-8 BOM detected in $($_.FullName)"
                }
                if ($_.Name -notlike "*_test.gno" -and $_.Name -notlike "*_filetest.gno") {
                    foreach ($line in [System.IO.File]::ReadAllLines($_.FullName)) {
                        $code = ($line -replace '//.*$', '')
                        if ($code -match '\bfloat(32|64)\b') {
                            throw "Floating-point type forbidden in GnoVM production code: $($_.FullName): $line"
                        }
                    }
                }
            }
        }

        Push-Location $gnoDir
        try {
            Invoke-Native -FilePath $GnoBin -Arguments @("list", "./...")

            $targets = @()
            if (Test-Path (Join-Path $gnoDir "p\ausd")) { $targets += "./p/ausd/..." }
            if (Test-Path (Join-Path $gnoDir "r\ausd")) { $targets += "./r/ausd/..." }
            if ($targets.Count -eq 0) { throw "No ./p/ausd or ./r/ausd packages found" }

            Invoke-Native -FilePath $GnoBin -Arguments (@("test", "-v") + $targets)
            Invoke-Native -FilePath $GnoBin -Arguments (@("lint") + $targets)
        } finally {
            Pop-Location
        }
    }
}

# 2. Off-chain Go services & parity fuzzer (CGO_ENABLED=0, zero third-party deps)
if (-not $SkipGo) {
    Invoke-Stage -Name "Go Off-Chain (CGO_ENABLED=0 / 0 deps / vet / test / build)" -Body {
        $goDir = Join-Path $RepoRoot "offchain"
        if (-not (Test-Path (Join-Path $goDir "go.mod"))) {
            throw "offchain/go.mod not found"
        }
        $prevCgo = $env:CGO_ENABLED
        Push-Location $goDir
        try {
            $env:CGO_ENABLED = "0"

            $modRes = Invoke-Native -FilePath "go" -Arguments @("list", "-m", "all") -CaptureOutput
            if ($modRes.ExitCode -ne 0) { throw "go list -m all exited $($modRes.ExitCode)" }
            $mods = @($modRes.Lines | Where-Object { $_.Trim() -ne "" })
            if ($mods.Count -ne 1) {
                throw "Expected 0 third-party Go modules, found: $($mods -join ', ')"
            }

            $fmtRes = Invoke-Native -FilePath "gofmt" -Arguments @("-l", ".") -CaptureOutput
            if ($fmtRes.ExitCode -ne 0) { throw "gofmt exited $($fmtRes.ExitCode)" }
            $unfmt = @($fmtRes.Lines | Where-Object { $_.Trim() -ne "" })
            if ($unfmt.Count -gt 0) {
                throw "Unformatted Go files: $($unfmt -join ', ')"
            }

            Invoke-Native -FilePath "go" -Arguments @("vet", "./...")
            Invoke-Native -FilePath "go" -Arguments @("test", "-v", "-count=1", "./...")
            Invoke-Native -FilePath "go" -Arguments @("build", "./...")

            if (-not $SkipFuzz) {
                foreach ($target in @("FuzzStabilityPoolConservation", "FuzzBaseRateDecay", "FuzzMulDivU128x64", "FuzzICRRounding")) {
                    Write-Host "[FUZZ] $target (-fuzztime=$FuzzTime)" -ForegroundColor DarkCyan
                    Invoke-Native -FilePath "go" -Arguments @("test", "./pkg/mathfuzz", "-run=^$", "-fuzz=^$target$", "-fuzztime=$FuzzTime")
                }
            }
        } finally {
            if ($null -eq $prevCgo) { Remove-Item Env:\CGO_ENABLED -ErrorAction SilentlyContinue } else { $env:CGO_ENABLED = $prevCgo }
            Pop-Location
        }
    }
}

# 3. TypeScript SDK (@ausd/sdk, zero runtime deps)
if (-not $SkipSdk) {
    Invoke-Stage -Name "TypeScript SDK (@ausd/sdk — 0 runtime deps / typecheck / test)" -Body {
        $sdkDir = Join-Path $RepoRoot "sdk\ts"
        $pkgJson = Get-Content -Raw (Join-Path $sdkDir "package.json") | ConvertFrom-Json
        if ($null -ne $pkgJson.PSObject.Properties["dependencies"] -and @($pkgJson.dependencies.PSObject.Properties).Count -gt 0) {
            throw "@ausd/sdk must have zero runtime dependencies"
        }
        Push-Location $sdkDir
        try {
            Invoke-Native -FilePath "npm" -Arguments @("run", "typecheck")
            Invoke-Native -FilePath "npm" -Arguments @("test")
        } finally {
            Pop-Location
        }
    }
}

# 4. React + Vite Web dApp
if (-not $SkipWeb) {
    Invoke-Stage -Name "Web dApp (tsc --noEmit / vite build)" -Body {
        $webDir = Join-Path $RepoRoot "web"
        Push-Location $webDir
        try {
            Invoke-Native -FilePath "npx" -Arguments @("tsc", "--noEmit")
            Invoke-Native -FilePath "npm" -Arguments @("run", "build")
        } finally {
            Pop-Location
        }
    }
}

Write-Host "`n==================== TEST-ALL SUMMARY ====================" -ForegroundColor Cyan
$results | Format-Table -AutoSize Stage, Status, Elapsed, Detail | Out-String | Write-Host

$failed = @($results | Where-Object { $_.Status -ne "PASS" })
if ($failed.Count -gt 0) {
    throw "$($failed.Count) verification stage(s) failed."
}
Write-Host "All $($results.Count) stage(s) PASSED." -ForegroundColor Green
