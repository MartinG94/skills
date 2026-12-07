<#
.SYNOPSIS
    Sincroniza las skills planas de C:\git\skills hacia plugins nativos de Antigravity
    y un núcleo global reducido en ~/.gemini/config/.

.DESCRIPTION
    Lee plugins-manifest.json y materializa de forma idempotente:
      - ~/.gemini/config/skills.json (apuntando a C:/git/skills con include_only para las coreSkills)
      - Limpieza de junctions legacy gestionadas en ~/.gemini/config/skills/ (preservando entradas ajenas como twg*)
      - ~/.gemini/config/plugins/<plugin>/plugin.json (disabled: true por defecto)
      - ~/.gemini/config/plugins/<plugin>/skills/<skill> (copias reales sincronizadas con robocopy /MIR)
    No modifica config.json ni mueve archivos en C:\git\skills.

.EXAMPLE
    powershell -NoLogo -ExecutionPolicy Bypass -File "C:\git\skills\scripts\sync-agy-plugins.ps1" -DryRun
    powershell -NoLogo -ExecutionPolicy Bypass -File "C:\git\skills\scripts\sync-agy-plugins.ps1"
    powershell -NoLogo -ExecutionPolicy Bypass -File "C:\git\skills\scripts\sync-agy-plugins.ps1" -VerifyOnly
    powershell -NoLogo -ExecutionPolicy Bypass -File "C:\git\skills\scripts\sync-agy-plugins.ps1" -Rollback
#>
[CmdletBinding()]
param(
    [string]$SkillsRoot = "",
    [string]$AgyConfigRoot = "",
    [string]$ManifestPath = "",
    [switch]$DryRun,
    [switch]$VerifyOnly,
    [switch]$Rollback
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($SkillsRoot)) {
    $SkillsRoot = Split-Path -Parent $PSScriptRoot
}
if ([string]::IsNullOrWhiteSpace($AgyConfigRoot)) {
    $AgyConfigRoot = Join-Path $env:USERPROFILE ".gemini\config"
}
if ([string]::IsNullOrWhiteSpace($ManifestPath)) {
    $ManifestPath = Join-Path $SkillsRoot "plugins-manifest.json"
}

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Write-JsonNoBom {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)]$Object
    )
    $json = ($Object | ConvertTo-Json -Depth 10) + "`n"
    if ($DryRun) {
        Write-Host "[DRY-RUN] Escribiria JSON: $Path" -ForegroundColor Cyan
        return
    }
    [System.IO.File]::WriteAllText($Path, $json, $Utf8NoBom)
}

function Get-NormalizedPath {
    param([Parameter(Mandatory = $true)][string]$Path)
    $clean = $Path -replace '^\\\\\?\\', '' -replace '^\\\?\?\\', ''
    return [System.IO.Path]::GetFullPath($clean).TrimEnd('\', '/').ToLowerInvariant()
}

function Test-IsReparsePoint {
    param([Parameter(Mandatory = $true)][string]$Path)
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
    if ($null -eq $item) { return $false }
    return [bool]($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint)
}

function Get-JunctionTargetNormalized {
    param([Parameter(Mandatory = $true)][string]$Path)
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
    if ($null -eq $item) { return $null }
    $target = $item.Target
    if ($target -is [System.Array]) {
        if ($target.Count -eq 0) { return $null }
        $target = $target[0]
    }
    if ([string]::IsNullOrWhiteSpace($target)) { return $null }
    return (Get-NormalizedPath -Path $target)
}

function Remove-JunctionSafe {
    param([Parameter(Mandatory = $true)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return }
    if (-not (Test-IsReparsePoint -Path $Path)) {
        throw "SEGURIDAD: '$Path' no es un ReparsePoint/Junction. Abortando para no borrar datos reales."
    }
    if ($DryRun) {
        Write-Host "[DRY-RUN] Eliminaria junction: $Path" -ForegroundColor Yellow
        return
    }
    [System.IO.Directory]::Delete($Path, $false)
}

function Ensure-Directory {
    param([Parameter(Mandatory = $true)][string]$Path)
    if (Test-Path -LiteralPath $Path) { return }
    if ($DryRun) {
        Write-Host "[DRY-RUN] Crearia directorio: $Path" -ForegroundColor Cyan
        return
    }
    New-Item -ItemType Directory -Force -Path $Path | Out-Null
}

function Sync-Junction {
    param(
        [Parameter(Mandatory = $true)][string]$LinkPath,
        [Parameter(Mandatory = $true)][string]$TargetPath
    )
    $expectedNorm = Get-NormalizedPath -Path $TargetPath
    if (Test-Path -LiteralPath $LinkPath) {
        if (-not (Test-IsReparsePoint -Path $LinkPath)) {
            throw "SEGURIDAD: '$LinkPath' existe como directorio/archivo real (no junction). Abortando."
        }
        $actualNorm = Get-JunctionTargetNormalized -Path $LinkPath
        if ($actualNorm -eq $expectedNorm) {
            return "ok"
        }
        Remove-JunctionSafe -Path $LinkPath
    }
    if ($DryRun) {
        Write-Host "[DRY-RUN] Crearia junction: $LinkPath -> $TargetPath" -ForegroundColor Green
        return "created"
    }
    New-Item -ItemType Junction -Path $LinkPath -Target $TargetPath | Out-Null
    return "created"
}

function Test-IsUnderRoot {
    param(
        [Parameter(Mandatory = $true)][string]$CandidatePath,
        [Parameter(Mandatory = $true)][string]$RootPath
    )
    $candNorm = Get-NormalizedPath -Path $CandidatePath
    $rootNorm = Get-NormalizedPath -Path $RootPath
    return ($candNorm -eq $rootNorm) -or $candNorm.StartsWith($rootNorm + "\")
}

function Remove-ManagedJunctions {
    param(
        [Parameter(Mandatory = $true)][string]$DirPath,
        [Parameter(Mandatory = $true)][string]$ManagedRoot
    )
    if (-not (Test-Path -LiteralPath $DirPath)) { return 0 }

    if (Test-IsReparsePoint -Path $DirPath) {
        $targetNorm = Get-JunctionTargetNormalized -Path $DirPath
        if ($null -ne $targetNorm -and (Test-IsUnderRoot -CandidatePath $targetNorm -RootPath $ManagedRoot)) {
            Remove-JunctionSafe -Path $DirPath
            return 1
        }
        return 0
    }

    $removed = 0
    foreach ($entry in (Get-ChildItem -LiteralPath $DirPath -Force)) {
        if (-not ($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { continue }
        $targetNorm = Get-JunctionTargetNormalized -Path $entry.FullName
        if ($null -ne $targetNorm -and (Test-IsUnderRoot -CandidatePath $targetNorm -RootPath $ManagedRoot)) {
            Remove-JunctionSafe -Path $entry.FullName
            $removed++
        }
    }
    return $removed
}

function Reconcile-CopiedSkillsDirectory {
    param(
        [Parameter(Mandatory = $true)][string]$DirPath,
        [Parameter(Mandatory = $true)][string[]]$DesiredSkills,
        [Parameter(Mandatory = $true)][string]$RootSkillsPath
    )
    Ensure-Directory -Path $DirPath

    $desiredSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($s in $DesiredSkills) { [void]$desiredSet.Add($s) }

    $removed = 0
    $synced = 0
    $kept = 0

    if ((Test-Path -LiteralPath $DirPath) -and -not ($DryRun -and (Test-IsReparsePoint -Path $DirPath))) {
        foreach ($entry in (Get-ChildItem -LiteralPath $DirPath -Force)) {
            if ($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
                Remove-JunctionSafe -Path $entry.FullName
                $removed++
            } elseif (-not $desiredSet.Contains($entry.Name)) {
                if ($DryRun) {
                    Write-Host "[DRY-RUN] Eliminaria directorio/archivo obsoleto: $($entry.FullName)" -ForegroundColor Yellow
                } else {
                    Remove-Item -LiteralPath $entry.FullName -Recurse -Force
                }
                $removed++
            }
        }
    }

    foreach ($skillName in $DesiredSkills) {
        $dst = Join-Path $DirPath $skillName
        $src = Join-Path $RootSkillsPath $skillName
        if ($DryRun) {
            if ((Test-Path -LiteralPath $dst) -and -not (Test-IsReparsePoint -Path $dst)) {
                Write-Host "[DRY-RUN] Sincronizaria copia (robocopy /MIR): $src -> $dst" -ForegroundColor Cyan
            } else {
                Write-Host "[DRY-RUN] Crearia copia (robocopy /MIR): $src -> $dst" -ForegroundColor Green
            }
            $synced++
        } else {
            Ensure-Directory -Path $dst
            & robocopy.exe $src $dst /MIR /XD .git __pycache__ .pytest_cache /NFL /NDL /NJH /NJS /NP /R:2 /W:1 | Out-Null
            $rc = $LASTEXITCODE
            if ($rc -ge 8) {
                throw "Error en robocopy (exit code $rc) sincronizando '$src' -> '$dst'"
            }
            if ($rc -eq 0) { $kept++ } else { $synced++ }
        }
    }

    return @{ Synced = $synced; Kept = $kept; Removed = $removed }
}

# --- Carga y validacion del manifiesto ---
if (-not (Test-Path -LiteralPath $ManifestPath)) {
    throw "No se encontro el manifiesto en: $ManifestPath"
}
$manifest = Get-Content -LiteralPath $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json

$coreSkills = @($manifest.coreSkills)
$excludedSkills = @($manifest.excludedSkills)
$plugins = @($manifest.plugins)

# Validar existencia de todas las skills declaradas
$declaredAll = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$missingDeclared = @()

foreach ($s in $coreSkills) {
    [void]$declaredAll.Add($s)
    if (-not (Test-Path -LiteralPath (Join-Path (Join-Path $SkillsRoot $s) "SKILL.md"))) {
        $missingDeclared += "core:$s"
    }
}
foreach ($s in $excludedSkills) {
    [void]$declaredAll.Add($s)
    if (-not (Test-Path -LiteralPath (Join-Path (Join-Path $SkillsRoot $s) "SKILL.md"))) {
        $missingDeclared += "excluded:$s"
    }
}
foreach ($p in $plugins) {
    foreach ($s in @($p.skills)) {
        [void]$declaredAll.Add($s)
        if (-not (Test-Path -LiteralPath (Join-Path (Join-Path $SkillsRoot $s) "SKILL.md"))) {
            $missingDeclared += "plugin[$($p.name)]:$s"
        }
    }
}

if ($missingDeclared.Count -gt 0) {
    Write-Error ("Faltan archivos SKILL.md en '$SkillsRoot' para: " + ($missingDeclared -join ", "))
    exit 1
}

# Detectar drift (skills con SKILL.md en $SkillsRoot no listadas en el manifiesto)
$driftSkills = @()
foreach ($dir in (Get-ChildItem -LiteralPath $SkillsRoot -Directory -Force)) {
    if ($dir.Name.StartsWith('.')) { continue }
    if (Test-Path -LiteralPath (Join-Path $dir.FullName "SKILL.md")) {
        if (-not $declaredAll.Contains($dir.Name)) {
            $driftSkills += $dir.Name
        }
    }
}

foreach ($d in $driftSkills) {
    Write-Host "[WARN] Drift: skill no asignada en plugins-manifest.json -> $d" -ForegroundColor Yellow
}

$globalSkillsPath = Join-Path $AgyConfigRoot "skills"
$skillsJsonPath = Join-Path $AgyConfigRoot "skills.json"
$skillsJsonBakPath = Join-Path $AgyConfigRoot "skills.json.bak"
$pluginsRootPath = Join-Path $AgyConfigRoot "plugins"

# --- Modo Rollback ---
if ($Rollback) {
    Write-Host "=== Ejecutando Rollback ===" -ForegroundColor Cyan
    foreach ($p in $plugins) {
        $pDir = Join-Path $pluginsRootPath $p.name
        if (Test-Path -LiteralPath $pDir) {
            $pSkillsDir = Join-Path $pDir "skills"
            if (Test-Path -LiteralPath $pSkillsDir) {
                foreach ($entry in (Get-ChildItem -LiteralPath $pSkillsDir -Force)) {
                    if ($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
                        Remove-JunctionSafe -Path $entry.FullName
                    } elseif ($DryRun) {
                        Write-Host "[DRY-RUN] Eliminaria copia de skill: $($entry.FullName)" -ForegroundColor Yellow
                    } else {
                        Remove-Item -LiteralPath $entry.FullName -Recurse -Force
                    }
                }
                if (-not $DryRun) { Remove-Item -LiteralPath $pSkillsDir -Force }
            }
            $pJson = Join-Path $pDir "plugin.json"
            if ((Test-Path -LiteralPath $pJson) -and -not $DryRun) { Remove-Item -LiteralPath $pJson -Force }
            if ((Test-Path -LiteralPath $pDir) -and -not $DryRun) {
                $remaining = @(Get-ChildItem -LiteralPath $pDir -Force)
                if ($remaining.Count -eq 0) { Remove-Item -LiteralPath $pDir -Force }
            }
            Write-Host "Plugin removido: $($p.name)" -ForegroundColor Green
        }
    }

    if (Test-Path -LiteralPath $globalSkillsPath) {
        if (Test-IsReparsePoint -Path $globalSkillsPath) {
            Remove-JunctionSafe -Path $globalSkillsPath
        } else {
            [void](Remove-ManagedJunctions -DirPath $globalSkillsPath -ManagedRoot $SkillsRoot)
        }
    }

    if (Test-Path -LiteralPath $skillsJsonBakPath) {
        if ($DryRun) {
            Write-Host "[DRY-RUN] Restauraria $skillsJsonBakPath -> $skillsJsonPath" -ForegroundColor Cyan
        } else {
            Copy-Item -LiteralPath $skillsJsonBakPath -Destination $skillsJsonPath -Force
        }
    }
    Write-Host "Rollback completado." -ForegroundColor Green
    exit 0
}

# --- Modo VerifyOnly ---
if ($VerifyOnly) {
    $errors = @()

    if ($driftSkills.Count -gt 0) {
        $errors += "Drift detectado ($($driftSkills.Count)): $($driftSkills -join ', ')"
    }

    if (Test-Path -LiteralPath $globalSkillsPath) {
        if (Test-IsReparsePoint -Path $globalSkillsPath) {
            $tNorm = Get-JunctionTargetNormalized -Path $globalSkillsPath
            if ($null -ne $tNorm -and (Test-IsUnderRoot -CandidatePath $tNorm -RootPath $SkillsRoot)) {
                $errors += "$globalSkillsPath sigue siendo una junction hacia $SkillsRoot"
            }
        } else {
            foreach ($entry in (Get-ChildItem -LiteralPath $globalSkillsPath -Force)) {
                if (-not ($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { continue }
                $tNorm = Get-JunctionTargetNormalized -Path $entry.FullName
                if ($null -ne $tNorm -and (Test-IsUnderRoot -CandidatePath $tNorm -RootPath $SkillsRoot)) {
                    $errors += "Queda junction legacy gestionada en ${globalSkillsPath}: $($entry.Name) -> $tNorm"
                }
            }
        }
    }

    if (-not (Test-Path -LiteralPath $skillsJsonPath)) {
        $errors += "Falta $skillsJsonPath"
    } else {
        try {
            $sj = Get-Content -LiteralPath $skillsJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
            $entries = @($sj.entries)
            if ($entries.Count -ne 1) {
                $errors += "$skillsJsonPath debe tener exactamente 1 entry (encontradas: $($entries.Count))"
            } else {
                $entryPathNorm = Get-NormalizedPath -Path $entries[0].path
                $expectedRootNorm = Get-NormalizedPath -Path $SkillsRoot
                if ($entryPathNorm -ne $expectedRootNorm) {
                    $errors += "$skillsJsonPath entry.path '$entryPathNorm' != '$expectedRootNorm'"
                }
                $actualInclude = @($entries[0].include_only)
                $expectedSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
                foreach ($s in $coreSkills) { [void]$expectedSet.Add($s) }
                $actualSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
                foreach ($s in $actualInclude) { [void]$actualSet.Add($s) }
                if ($actualInclude.Count -ne $coreSkills.Count -or -not $expectedSet.SetEquals($actualSet)) {
                    $errors += "$skillsJsonPath include_only no coincide con coreSkills ($($actualInclude.Count) vs $($coreSkills.Count))"
                }
            }
        } catch {
            $errors += "$skillsJsonPath no es JSON valido: $_"
        }
    }

    foreach ($p in $plugins) {
        $pDir = Join-Path $pluginsRootPath $p.name
        $pJsonPath = Join-Path $pDir "plugin.json"
        $pSkillsDir = Join-Path $pDir "skills"

        if (-not (Test-Path -LiteralPath $pJsonPath)) {
            $errors += "Falta plugin.json en $pDir"
        } else {
            try {
                $pj = Get-Content -LiteralPath $pJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
                if ($pj.name -ne $p.name) { $errors += "plugin.json name mismatch en $($p.name)" }
                if ($pj.disabled -ne $true) { $errors += "plugin.json disabled != true en $($p.name)" }
            } catch {
                $errors += "plugin.json invalido en $($p.name): $_"
            }
        }

        if (-not (Test-Path -LiteralPath $pSkillsDir)) {
            $errors += "Falta carpeta skills en $pDir"
        } else {
            $pDesired = @($p.skills)
            $pActual = @(Get-ChildItem -LiteralPath $pSkillsDir -Force)
            if ($pActual.Count -ne $pDesired.Count) {
                $errors += "Plugin $($p.name): esperadas $($pDesired.Count) skills, encontradas $($pActual.Count)"
            }
            foreach ($s in $pDesired) {
                $sp = Join-Path $pSkillsDir $s
                $srcSkillMd = Join-Path (Join-Path $SkillsRoot $s) "SKILL.md"
                $dstSkillMd = Join-Path $sp "SKILL.md"
                if (-not (Test-Path -LiteralPath $sp)) {
                    $errors += "Plugin $($p.name): falta copia de skill $s"
                } elseif (Test-IsReparsePoint -Path $sp) {
                    $errors += "Plugin $($p.name): $s sigue siendo junction (debe ser directorio real)"
                } elseif (-not (Test-Path -LiteralPath $dstSkillMd)) {
                    $errors += "Plugin $($p.name): falta SKILL.md en $sp"
                } else {
                    $srcHash = (Get-FileHash -LiteralPath $srcSkillMd -Algorithm SHA256).Hash
                    $dstHash = (Get-FileHash -LiteralPath $dstSkillMd -Algorithm SHA256).Hash
                    if ($srcHash -ne $dstHash) {
                        $errors += "Plugin $($p.name): SKILL.md desincronizado en $s"
                    }
                }
            }
        }
    }

    if ($errors.Count -gt 0) {
        Write-Host "=== VERIFICACION FALLIDA ($($errors.Count) errores) ===" -ForegroundColor Red
        foreach ($e in $errors) { Write-Host " - $e" -ForegroundColor Red }
        exit 1
    }

    $totalPluginSkills = ($plugins | ForEach-Object { @($_.skills).Count } | Measure-Object -Sum).Sum
    Write-Host "=== VERIFICACION EXITOSA ===" -ForegroundColor Green
    Write-Host "Plugins verificados: $($plugins.Count) ($totalPluginSkills copias reales sincronizadas)"
    Write-Host "Skills core globales (skills.json include_only): $($coreSkills.Count)"
    Write-Host "Skills excluidas (alias legacy): $($excludedSkills.Count)"
    Write-Host "Drift: 0"
    exit 0
}

# --- Modo Sync Normal ---
Ensure-Directory -Path $AgyConfigRoot
Ensure-Directory -Path $pluginsRootPath

# 1. Backup y actualizacion de skills.json con include_only para coreSkills
if ((Test-Path -LiteralPath $skillsJsonPath) -and -not (Test-Path -LiteralPath $skillsJsonBakPath)) {
    if ($DryRun) {
        Write-Host "[DRY-RUN] Crearia backup: $skillsJsonBakPath" -ForegroundColor Cyan
    } else {
        Copy-Item -LiteralPath $skillsJsonPath -Destination $skillsJsonBakPath -Force
    }
}
$skillsRootSlash = ($SkillsRoot -replace '\\', '/').TrimEnd('/')
$skillsJsonObj = [ordered]@{
    entries = @(
        [ordered]@{
            path         = $skillsRootSlash
            include_only = @($coreSkills)
        }
    )
}
Write-JsonNoBom -Path $skillsJsonPath -Object $skillsJsonObj

# 2. Limpiar junctions legacy gestionadas en ~/.gemini/config/skills (preservando entradas ajenas como twg*)
$removedCoreJunctions = Remove-ManagedJunctions -DirPath $globalSkillsPath -ManagedRoot $SkillsRoot

# 3. Materializar los plugins con copias reales sincronizadas
$pluginSummaries = @()
foreach ($p in $plugins) {
    $pDir = Join-Path $pluginsRootPath $p.name
    $pSkillsDir = Join-Path $pDir "skills"
    Ensure-Directory -Path $pDir

    $pluginManifest = [ordered]@{
        name        = $p.name
        displayName = $p.displayName
        version     = $p.version
        description = $p.description
        author      = $p.author
        disabled    = [bool]$p.disabled
    }
    Write-JsonNoBom -Path (Join-Path $pDir "plugin.json") -Object $pluginManifest

    $stats = Reconcile-CopiedSkillsDirectory -DirPath $pSkillsDir -DesiredSkills @($p.skills) -RootSkillsPath $SkillsRoot
    $pluginSummaries += "$($p.name) (sincronizados=$($stats.Synced), sin_cambios=$($stats.Kept), removidos=$($stats.Removed))"
}

Write-Host "=== SINCRONIZACION COMPLETADA ===" -ForegroundColor Green
Write-Host "Core global (skills.json -> $skillsRootSlash): $($coreSkills.Count) include_only, junctions legacy removidas=$removedCoreJunctions"
foreach ($ps in $pluginSummaries) {
    Write-Host "Plugin $ps"
}
if ($driftSkills.Count -gt 0) {
    Write-Host "Advertencias de drift: $($driftSkills.Count)" -ForegroundColor Yellow
}
exit 0
