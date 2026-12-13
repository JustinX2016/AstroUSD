# sync-deps.ps1 — Mirrors every upstream Gno dependency required by aUSD into ./gno
# so that `gno test ./p/ausd/...` (and later ./r/ausd/...) resolves 100% offline.
#
#   * AstroOracle v2 stack  : p/astrooracle/{types_v2,verifier_v2,ringbuf_v2,gnoswap_twap}
#                             r/astrooracle/{oracle_v2,por_v2}         (from -AstroOracleRepo)
#   * Gno standard examples : p/nt/{avl,grc20,ownable,seqid,ufmt,uassert,urequire,testutils}/v0
#                             r/nt/grc20reg/v0                          (from gno@v1.8.1 / GNOROOT)
#   * Transitive closure    : every `gno.land/...` import of the above (non-test files) is
#                             resolved recursively and mirrored too.
#
# Upstream *_test.gno / *_filetest.gno / filetests/ are NOT copied (mirrors are local-test only,
# never deployed). All files are written UTF-8 without BOM. Also (re)writes gno/gnowork.toml.
param(
    [string]$AstroOracleRepo = "C:\Users\Hi\AstroOracle",
    [string]$GnoExamplesRoot = ""   # path to ".../examples/gno.land"; auto-detected when empty
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$DstGno = Join-Path $RepoRoot "gno"
$utf8NoBom = [System.Text.UTF8Encoding]::new($false)

$AstroSrc = Join-Path $AstroOracleRepo "gno"
if (-not (Test-Path $AstroSrc)) { throw "AstroOracle gno directory not found: $AstroSrc" }

# ---------------------------------------------------------------- examples root discovery
function Resolve-ExamplesRoots {
    param([string]$Explicit)
    $roots = New-Object System.Collections.Generic.List[string]
    if ($Explicit) { $roots.Add($Explicit) }
    # 1) gno@v1.8.1 in GOMODCACHE (has p/nt/grc20/v0 + r/nt/grc20reg/v0)
    $modCache = ""
    try { $modCache = (& go env GOMODCACHE 2>$null | Out-String).Trim() } catch {}
    if (-not $modCache) { $modCache = Join-Path $env:USERPROFILE "go\pkg\mod" }
    $v181 = Join-Path $modCache "github.com\gnolang\gno@v1.8.1\examples\gno.land"
    if (Test-Path $v181) { $roots.Add($v181) }
    # 2) GNOROOT (env, then `gno env`)
    $gnoRoot = $env:GNOROOT
    if (-not $gnoRoot) {
        try {
            $line = (& gno env 2>$null | Select-String '^GNOROOT=' | Select-Object -First 1)
            if ($line) { $gnoRoot = ($line.ToString() -replace '^GNOROOT="?(.*?)"?$', '$1').Replace('\\', '\') }
        } catch {}
    }
    if ($gnoRoot) {
        $ex = Join-Path $gnoRoot "examples\gno.land"
        if (Test-Path $ex) { $roots.Add($ex) }
    }
    if ($roots.Count -eq 0) { throw "No Gno examples root found (set -GnoExamplesRoot)" }
    return $roots
}

$ExampleRoots = Resolve-ExamplesRoots -Explicit $GnoExamplesRoot

# Map an import path ("gno.land/p/nt/avl/v0") to its upstream source directory.
function Resolve-Source {
    param([string]$ImportPath)
    $rel = $ImportPath.Substring("gno.land/".Length).Replace('/', '\')
    if ($ImportPath -like "gno.land/p/astrooracle/*" -or $ImportPath -like "gno.land/r/astrooracle/*") {
        $d = Join-Path $AstroSrc $rel
        if (Test-Path (Join-Path $d "gnomod.toml")) { return $d }
        return $null
    }
    foreach ($root in $ExampleRoots) {
        $d = Join-Path $root $rel
        if (Test-Path (Join-Path $d "gnomod.toml")) { return $d }
    }
    return $null
}

function Test-ShippedFile {
    param($File)
    if ($File.Name -eq "gnomod.toml") { return $true }
    return ($File.Extension -eq ".gno" -and $File.Name -notlike "*_test.gno" -and $File.Name -notlike "*_filetest.gno")
}

# Extract gno.land import paths from import specs only (ignores comments / string literals in code).
function Get-GnoImports {
    param([string]$Dir)
    $set = New-Object System.Collections.Generic.HashSet[string]
    Get-ChildItem -Path $Dir -File -Filter "*.gno" | Where-Object { Test-ShippedFile $_ } | ForEach-Object {
        $inBlock = $false
        foreach ($line in [System.IO.File]::ReadAllLines($_.FullName)) {
            $t = $line.Trim()
            if ($t -match '^(func|type|var|const)\b') { break }
            if ($t -match '^import\s*\($') { $inBlock = $true; continue }
            if ($inBlock -and $t -eq ')') { $inBlock = $false; continue }
            $spec = $null
            if ($inBlock) { $spec = $t }
            elseif ($t -match '^import\s+(.+)$') { $spec = $Matches[1] }
            if ($spec -and $spec -match '^(?:[\w\.]+\s+)?"(gno\.land/[^"]+)"') { [void]$set.Add($Matches[1]) }
        }
    }
    return $set
}

# ---------------------------------------------------------------- dependency closure
$Roots = @(
    "gno.land/p/astrooracle/types_v2",
    "gno.land/p/astrooracle/verifier_v2",
    "gno.land/p/astrooracle/ringbuf_v2",
    "gno.land/p/astrooracle/gnoswap_twap",
    "gno.land/r/astrooracle/oracle_v2",
    "gno.land/r/astrooracle/por_v2",
    "gno.land/p/nt/avl/v0",
    "gno.land/p/nt/grc20/v0",
    "gno.land/p/nt/ownable/v0",
    "gno.land/p/nt/seqid/v0",
    "gno.land/p/nt/ufmt/v0",
    "gno.land/p/nt/uassert/v0",
    "gno.land/p/nt/urequire/v0",
    "gno.land/p/nt/testutils/v0",
    "gno.land/r/nt/grc20reg/v0"
)

$resolved = [ordered]@{}
$queue = New-Object System.Collections.Generic.Queue[string]
foreach ($r in $Roots) { $queue.Enqueue($r) }
while ($queue.Count -gt 0) {
    $imp = $queue.Dequeue()
    if ($resolved.Contains($imp)) { continue }
    if ($imp -like "gno.land/p/ausd/*" -or $imp -like "gno.land/r/ausd/*") { continue }
    $src = Resolve-Source -ImportPath $imp
    if (-not $src) { throw "Cannot resolve upstream source for $imp" }
    $resolved[$imp] = $src
    foreach ($dep in (Get-GnoImports -Dir $src)) {
        if (-not $resolved.Contains($dep)) { $queue.Enqueue($dep) }
    }
}

# ---------------------------------------------------------------- mirror
foreach ($imp in $resolved.Keys) {
    $src = $resolved[$imp]
    $rel = $imp.Substring("gno.land/".Length).Replace('/', '\')
    $dst = Join-Path $DstGno $rel
    if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
    New-Item -ItemType Directory -Force -Path $dst | Out-Null
    Get-ChildItem -Path $src -File | Where-Object { Test-ShippedFile $_ } | ForEach-Object {
        $content = [System.IO.File]::ReadAllText($_.FullName)
        if ($content.Length -gt 0 -and $content[0] -eq [char]0xFEFF) { $content = $content.Substring(1) }
        [System.IO.File]::WriteAllText((Join-Path $dst $_.Name), $content, $utf8NoBom)
    }
    Write-Host ("Synced {0,-42} <- {1}" -f $imp, $src) -ForegroundColor Cyan
}

# ---------------------------------------------------------------- workspace file
$workToml = Join-Path $DstGno "gnowork.toml"
[System.IO.File]::WriteAllText($workToml, "# Gno workspace root for aUSD (local packages resolve from this directory).`n", $utf8NoBom)

Write-Host ("Mirrored {0} upstream packages into {1}" -f $resolved.Count, $DstGno) -ForegroundColor Green
