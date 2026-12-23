# probe.ps1 - headless probe for the oc-taskbar plugin
#
# Purpose:
#   Start a real opencode client with --print-logs, let the oc-taskbar plugin
#   write its state lines to the file named by OC_TASKBAR_PROBE, wait $Seconds
#   seconds, stop that client, and check the captured probe lines plus the
#   recent opencode TUI log for plugin load signals.
#
# Usage:
#   pwsh -NoProfile -File scripts\probe.ps1
#   (Windows PowerShell 5.1 is also supported; -Seconds N overrides the 14s wait)
#
# Run this probe ALONE, never in parallel with other tasks:
#   the plugin inside the probe client treats any other task's completion as a
#   background task finishing, sends a notification, and disturbs the result
#   (notify send lines, shifted job counts).
#
# Process kill filter (safety):
#   cleanup stops only processes that carry --print-logs on the command line,
#   were created at or after probe start, are not in the opencode.exe PID set
#   captured before launch, are not the calling shell or any of its ancestors,
#   and are not the current PowerShell process. The user's running TUI and
#   service processes (opencode.exe) are therefore never touched.
#
# Output is ASCII-only; check lines start with [PASS] / [FAIL] / [WARN].
# Log text is never echoed; only the short values named in the probe spec are
# printed. Saved as ASCII, no BOM.

param(
  [int]$Seconds = 14,
  [string]$WorkDir = (Split-Path -Parent $PSScriptRoot)
)

$script:hasFail = $false
$script:t0 = $null
$script:before = @()
$script:probeProc = $null

function Write-Check {
  param([string]$Kind, [string]$Message)
  if ($Kind -eq 'FAIL') { $script:hasFail = $true }
  Write-Output ("[{0}] {1}" -f $Kind, $Message)
}

function Test-CommandLineHas {
  param($CommandLine, [string]$Needle)
  if ($null -eq $CommandLine) { return $false }
  return ([string]$CommandLine).IndexOf($Needle, [System.StringComparison]::Ordinal) -ge 0
}

function ConvertTo-ProcessDate {
  param($Value)
  if ($null -eq $Value) { return $null }
  if ($Value -is [datetime]) { return $Value }
  try {
    return [datetime]$Value
  } catch {
    return $null
  }
}

function Get-AncestorPids {
  param($ProcessTable)
  $parentOf = @{}
  foreach ($proc in $ProcessTable) {
    $parentOf[[int]$proc.ProcessId] = [int]$proc.ParentProcessId
  }
  $result = @{}
  $cur = [int]$PID
  for ($i = 0; $i -lt 256; $i++) {
    if ($result.ContainsKey($cur)) { break }
    $result[$cur] = $true
    if (-not $parentOf.ContainsKey($cur)) { break }
    $next = $parentOf[$cur]
    if ($next -le 0 -or $next -eq $cur) { break }
    $cur = $next
  }
  return $result
}

function Invoke-ProbeCleanup {
  $all = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
  $beforeSet = @{}
  foreach ($b in $script:before) { $beforeSet[[int]$b] = $true }
  $ancestors = Get-AncestorPids -ProcessTable $all
  $selfPid = [int]$PID

  if ($null -ne $script:t0) {
    foreach ($proc in $all) {
      $procId = [int]$proc.ProcessId
      if ($procId -eq $selfPid) { continue }
      if ($beforeSet.ContainsKey($procId)) { continue }
      if ($ancestors.ContainsKey($procId)) { continue }
      if (-not (Test-CommandLineHas -CommandLine $proc.CommandLine -Needle '--print-logs')) { continue }
      $created = ConvertTo-ProcessDate -Value $proc.CreationDate
      if ($null -eq $created) { continue }
      if ($created -lt $script:t0) { continue }
      Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    }
  }

  if ($null -ne $script:probeProc) {
    try {
      $script:probeProc.Refresh()
      if (-not $script:probeProc.HasExited) {
        Stop-Process -Id $script:probeProc.Id -Force -ErrorAction SilentlyContinue
      }
    } catch {
    }
  }
}

function Get-ResidualProbePids {
  Start-Sleep -Seconds 1
  $all = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
  $beforeSet = @{}
  foreach ($b in $script:before) { $beforeSet[[int]$b] = $true }
  foreach ($proc in $all) {
    if ([string]$proc.Name -ne 'opencode.exe') { continue }
    if (-not (Test-CommandLineHas -CommandLine $proc.CommandLine -Needle '--print-logs')) { continue }
    $procId = [int]$proc.ProcessId
    if ($beforeSet.ContainsKey($procId)) { continue }
    $procId
  }
}

function Read-ProbeLines {
  param([string]$Path)
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return }
  Get-Content -LiteralPath $Path -Encoding UTF8 -ErrorAction Stop
}

function Read-LogTailText {
  param([string]$Path, [int64]$MaxBytes)
  $fs = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
  try {
    $len = $fs.Length
    $start = [int64]0
    if ($len -gt $MaxBytes) { $start = $len - $MaxBytes }
    $null = $fs.Seek($start, [System.IO.SeekOrigin]::Begin)
    $count = [int]($len - $start)
    $buf = New-Object byte[] $count
    $read = 0
    while ($read -lt $count) {
      $n = $fs.Read($buf, $read, $count - $read)
      if ($n -le 0) { break }
      $read += $n
    }
    $enc = [System.Text.UTF8Encoding]::new($false)
    $text = $enc.GetString($buf, 0, $read)
    if ($start -gt 0) {
      $nl = $text.IndexOf([char]10)
      if ($nl -ge 0) { $text = $text.Substring($nl + 1) } else { $text = '' }
    }
    return $text
  } finally {
    $fs.Close()
  }
}

function Format-CrashText {
  param($ErrorRecord)
  $ex = $null
  if ($null -ne $ErrorRecord) { $ex = $ErrorRecord.Exception }
  $typeName = ''
  $msg = ''
  if ($null -ne $ex) {
    $typeName = $ex.GetType().FullName
    $msg = [string]$ex.Message
  }
  if ($msg.Length -gt 200) { $msg = $msg.Substring(0, 200) }
  return ("{0}: {1}" -f $typeName, $msg)
}

if (-not (Test-Path -LiteralPath $WorkDir -PathType Container)) {
  Write-Output ("[FAIL] work dir not found: {0}" -f $WorkDir)
  exit 2
}

$tempDir = Join-Path $env:TEMP "opencode"
$tag = Get-Date -Format "yyyyMMdd-HHmmss-fff"
$probeLog = Join-Path $tempDir ("probe-{0}.log" -f $tag)
$stdoutFile = Join-Path $tempDir ("probe-{0}.stdout.txt" -f $tag)
$stderrFile = Join-Path $tempDir ("probe-{0}.stderr.txt" -f $tag)

$hadProbeEnv = Test-Path -LiteralPath "Env:\OC_TASKBAR_PROBE"
$oldProbeEnv = $null
if ($hadProbeEnv) { $oldProbeEnv = $env:OC_TASKBAR_PROBE }

$crashed = $false
$crashText = ''

try {
  if (-not (Test-Path -LiteralPath $tempDir -PathType Container)) {
    New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
  }
  $env:OC_TASKBAR_PROBE = $probeLog

  $script:t0 = Get-Date

  foreach ($proc in @(Get-CimInstance Win32_Process -Filter "Name='opencode.exe'" -ErrorAction Stop)) {
    $script:before += [int]$proc.ProcessId
  }

  $exe = (Get-Command opencode.cmd -ErrorAction Stop).Source

  $script:probeProc = Start-Process -FilePath $exe -ArgumentList "--print-logs" -WorkingDirectory $WorkDir -RedirectStandardOutput $stdoutFile -RedirectStandardError $stderrFile -PassThru
  Start-Sleep -Seconds $Seconds
} catch {
  $crashed = $true
  $crashText = Format-CrashText -ErrorRecord $_
} finally {
  try { Invoke-ProbeCleanup } catch { }
  if ($hadProbeEnv) {
    $env:OC_TASKBAR_PROBE = $oldProbeEnv
  } else {
    Remove-Item -LiteralPath "Env:\OC_TASKBAR_PROBE" -ErrorAction SilentlyContinue
  }
}

if ($crashed) {
  Write-Output ("[FAIL] probe crashed: {0}" -f $crashText)
  exit 2
}

$exitCode = 0
try {
  # --- probe log checks ---
  $probeLines = @(Read-ProbeLines -Path $probeLog)

  $required = @(
    @{ Name = 'setup'; Pattern = 'setup'; Kind = 'plain'; Value = 'setup' },
    @{ Name = 'store create'; Pattern = 'store create #(\d+)'; Kind = 'capture' },
    @{ Name = 'footer body'; Pattern = 'footer body'; Kind = 'plain'; Value = 'footer body' },
    @{ Name = 'jobs'; Pattern = 'jobs (\d+) running=(\d+)'; Kind = 'jobs' },
    # The cost is the user's spending data and this repository is public: report
    # that the line exists, never the number.
    @{ Name = 'stats today'; Pattern = 'stats today cost=(\S+)'; Kind = 'plain'; Value = 'cost line present (value not printed)' },
    @{ Name = 'quota'; Pattern = 'quota ds=(\S+) glm=(\S+) mm=(\S+) mmPayg=(\S+) mmHost=(\S+) errors=(\S+)'; Kind = 'quota' },
    @{ Name = 'commands'; Pattern = 'commands statusline,quota,completed'; Kind = 'plain'; Value = 'statusline,quota,completed' },
    @{ Name = 'model events'; Pattern = 'model events subscribed'; Kind = 'plain'; Value = 'subscribed' }
  )

  foreach ($req in $required) {
    $hit = $false
    $pass = $false
    $warn = $false
    $outValue = ''
    foreach ($line in $probeLines) {
      $m = [regex]::Match([string]$line, $req.Pattern)
      if (-not $m.Success) { continue }
      $hit = $true
      if ($req.Kind -eq 'plain') {
        $outValue = $req.Value
        $pass = $true
      } elseif ($req.Kind -eq 'capture') {
        $outValue = $m.Groups[1].Value
        $pass = $true
      } elseif ($req.Kind -eq 'jobs') {
        $outValue = ("jobs={0} running={1}" -f $m.Groups[1].Value, $m.Groups[2].Value)
        $pass = $true
      } elseif ($req.Kind -eq 'quota') {
        $ds = $m.Groups[1].Value
        $glm = $m.Groups[2].Value
        $mm = $m.Groups[3].Value
        $mmPayg = $m.Groups[4].Value
        $mmHost = $m.Groups[5].Value
        $errors = $m.Groups[6].Value
        $outValue = ("ds={0} glm={1} mm={2} mmPayg={3} mmHost={4} errors={5}" -f $ds, $glm, $mm, $mmPayg, $mmHost, $errors)
        $pass = $true
        # A provider in error state means the plugin works and the upstream did not
        # answer: report it, but it is not a plugin load failure. A fetch that throws
        # is logged as "quota fail" and fails the failure-line check below.
        if ($ds -eq 'error' -or $glm -eq 'error' -or $mm -eq 'error' -or $mmPayg -eq 'error' -or $errors -ne '-') {
          $warn = $true
        }
      }
      break
    }
    if (-not $hit) {
      Write-Check -Kind 'FAIL' -Message ("{0}: missing" -f $req.Name)
    } elseif ($pass -and $warn) {
      Write-Check -Kind 'WARN' -Message ("{0}: {1}" -f $req.Name, $outValue)
    } elseif ($pass) {
      Write-Check -Kind 'PASS' -Message ("{0}: {1}" -f $req.Name, $outValue)
    } else {
      Write-Check -Kind 'FAIL' -Message ("{0}: {1}" -f $req.Name, $outValue)
    }
  }

  # --- failure lines ---
  $failRegex = '\b(fx|bucket|jobs|stats today|stats month|git|quota|commands|model events|notify send) fail\b'
  $failNames = @{ 'jobs' = $true; 'quota' = $true; 'commands' = $true; 'model events' = $true; 'stats today' = $true }
  $seenFail = @{}
  foreach ($line in $probeLines) {
    $m = [regex]::Match([string]$line, $failRegex)
    if (-not $m.Success) { continue }
    $name = $m.Groups[1].Value
    $label = ("{0} fail" -f $name)
    if ($seenFail.ContainsKey($label)) { continue }
    $seenFail[$label] = $true
    if ($failNames.ContainsKey($name)) {
      Write-Check -Kind 'FAIL' -Message ("failure line: {0}" -f $label)
    } else {
      Write-Check -Kind 'WARN' -Message ("failure line: {0}" -f $label)
    }
  }

  # --- interference hint ---
  $sawNotify = $false
  foreach ($line in $probeLines) {
    if ([regex]::IsMatch([string]$line, 'notify send n=')) { $sawNotify = $true; break }
  }
  if ($sawNotify) {
    Write-Check -Kind 'WARN' -Message 'a background task finished during the probe (notify send seen); results may be disturbed'
  }

  # --- TUI log tail ---
  $tuiLogPath = Join-Path $env:USERPROFILE ".local\share\opencode\log\opencode.log"
  if (-not (Test-Path -LiteralPath $tuiLogPath -PathType Leaf)) {
    Write-Check -Kind 'WARN' -Message ("tui log not found: {0}" -f $tuiLogPath)
  } else {
    $maxBytes = [int64](2 * 1024 * 1024)
    $tailText = Read-LogTailText -Path $tuiLogPath -MaxBytes $maxBytes
    $t0u = $script:t0.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss")
    $pluginLines = @()
    foreach ($line in @([regex]::Split($tailText, "\r?\n"))) {
      if ($line.IndexOf('component=plugin', [System.StringComparison]::Ordinal) -lt 0) { continue }
      $tm = [regex]::Match($line, 'timestamp=(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})')
      if (-not $tm.Success) { continue }
      if ([string]::CompareOrdinal($tm.Groups[1].Value, $t0u) -lt 0) { continue }
      $pluginLines += $line
    }

    $pluginsValue = $null
    foreach ($line in $pluginLines) {
      $pm = [regex]::Match($line, 'plugins=(\d+)')
      if ($pm.Success) { $pluginsValue = $pm.Groups[1].Value; break }
    }
    if ($null -ne $pluginsValue) {
      Write-Check -Kind 'PASS' -Message ("tui plugins: plugins={0}" -f $pluginsValue)
    } else {
      Write-Check -Kind 'FAIL' -Message 'tui plugins: no plugins= line in plugin reconciliation'
    }

    $loadErrCount = 0
    foreach ($line in $pluginLines) {
      if ($line.IndexOf('LoadError', [System.StringComparison]::Ordinal) -ge 0) { $loadErrCount++ }
    }
    if ($loadErrCount -eq 0) {
      Write-Check -Kind 'PASS' -Message 'tui LoadError: 0'
    } else {
      Write-Check -Kind 'FAIL' -Message ("tui LoadError: {0} line(s)" -f $loadErrCount)
    }
  }

  # --- residual processes ---
  $residual = @(Get-ResidualProbePids)
  if ($residual.Count -eq 0) {
    Write-Check -Kind 'PASS' -Message 'residual processes: 0'
  } else {
    $pidList = (($residual | ForEach-Object { [string]$_ }) -join ',')
    Write-Check -Kind 'FAIL' -Message ("residual processes: {0} (PID {1})" -f $residual.Count, $pidList)
  }

  $elapsed = ((Get-Date) - $script:t0).TotalSeconds
  $elapsedText = $elapsed.ToString("F1", [System.Globalization.CultureInfo]::InvariantCulture)

  Write-Output ("temp files: {0};{1};{2}" -f $probeLog, $stdoutFile, $stderrFile)
  if ($script:hasFail) {
    Write-Output ("PROBE FAIL ({0}s)" -f $elapsedText)
    $exitCode = 1
  } else {
    Write-Output ("PROBE PASS ({0}s)" -f $elapsedText)
    $exitCode = 0
  }
} catch {
  Write-Output ("[FAIL] probe crashed: {0}" -f (Format-CrashText -ErrorRecord $_))
  $exitCode = 2
}

exit $exitCode
