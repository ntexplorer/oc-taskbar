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
#   (Windows PowerShell 5.1 is also supported; -Seconds N overrides the 14s
#   wait, -PluginDir <dir> the deployed plugin path, -WorkDir <dir> the
#   repository)
#
# The probe loads the DEPLOYED copy of the plugin (<config>/plugins/oc-taskbar),
# not the working copy. When the two differ the script says so with a WARN.
#
# Run this probe ALONE, never in parallel with other tasks:
#   the plugin inside the probe client treats any other task's completion as a
#   background task finishing, sends a notification, and disturbs the result
#   (notify send lines, shifted job counts).
#
# Process kill filter (safety):
#   cleanup stops only processes that carry --print-logs on the command line
#   and are named opencode.exe or have "opencode" anywhere on their command
#   line (a plain case-insensitive substring match, so a probe run at the same
#   time by someone else would be stopped too: run this alone), were created
#   at or after probe start, are not in the opencode.exe PID set captured
#   before launch, are not the calling shell or any of its ancestors, and are
#   not the current PowerShell process. The user's running TUI and service
#   processes (opencode.exe) are therefore never touched. Any other process
#   that merely carries --print-logs is left alone.
#
# Temp files:
#   each run writes probe-<timestamp>.log, .stdout.txt and .stderr.txt to
#   %TEMP%\opencode. The two dumps are deleted after a clean pass. Only the
#   10 newest probe-<timestamp> sets are kept; older files are deleted.
#
# Output:
#   check lines start with [PASS] / [FAIL] / [WARN]; a WARN does not change
#   the exit code, so read the WARN lines too. Apart from file paths and
#   exception text the output is ASCII. Log text is never echoed; the day's
#   cost and the quota error reasons are not printed. This file is ASCII, no
#   BOM.

param(
  [int]$Seconds = 14,
  [string]$WorkDir = (Split-Path -Parent $PSScriptRoot),
  [string]$PluginDir = $(if ($env:USERPROFILE) { Join-Path $env:USERPROFILE ".config\opencode\plugins\oc-taskbar" } else { "" })
)

$script:hasFail = $false
$script:hasWarn = $false
$script:t0 = $null
$script:before = @()
$script:probeProc = $null

# Any terminating error that no try block below catches still ends with PROBE FAIL.
trap {
  Write-Output ("[FAIL] probe crashed: {0}" -f (Format-CrashText -ErrorRecord $_))
  Write-Output "PROBE FAIL (crashed)"
  exit 2
}

function Write-Check {
  param([string]$Kind, [string]$Message)
  if ($Kind -eq 'FAIL') { $script:hasFail = $true }
  if ($Kind -eq 'WARN') { $script:hasWarn = $true }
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

function Test-IsProbeProcess {
  param($Proc, $BeforeSet, $Ancestors, [switch]$UnknownDateCounts)
  $procId = [int]$Proc.ProcessId
  if ($procId -eq [int]$PID) { return $false }
  if ($BeforeSet.ContainsKey($procId)) { return $false }
  if ($Ancestors.ContainsKey($procId)) { return $false }
  $cmdLine = [string]$Proc.CommandLine
  if (-not (Test-CommandLineHas -CommandLine $cmdLine -Needle '--print-logs')) { return $false }
  if ([string]$Proc.Name -ine 'opencode.exe') {
    # Shells and runtimes only count when "opencode" is also a substring of
    # their command line (case-insensitive), so an unrelated process that
    # merely carries the flag is never touched.
    if ($cmdLine.IndexOf('opencode', [System.StringComparison]::OrdinalIgnoreCase) -lt 0) { return $false }
  }
  $created = ConvertTo-ProcessDate -Value $Proc.CreationDate
  # A process whose creation time cannot be read is never stopped. It is
  # counted as leftover, though, so that a leak cannot stay invisible.
  if ($null -eq $created) { return [bool]$UnknownDateCounts }
  if ($created -lt $script:t0) { return $false }
  return $true
}

function Invoke-ProbeCleanup {
  $all = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
  $beforeSet = @{}
  foreach ($b in $script:before) { $beforeSet[[int]$b] = $true }
  $ancestors = Get-AncestorPids -ProcessTable $all

  if ($null -ne $script:t0) {
    foreach ($proc in $all) {
      if (-not (Test-IsProbeProcess -Proc $proc -BeforeSet $beforeSet -Ancestors $ancestors)) { continue }
      Stop-Process -Id ([int]$proc.ProcessId) -Force -ErrorAction SilentlyContinue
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

function Get-ResidualState {
  Start-Sleep -Seconds 1
  $all = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
  $beforeSet = @{}
  foreach ($b in $script:before) { $beforeSet[[int]$b] = $true }
  $ancestors = Get-AncestorPids -ProcessTable $all
  $residual = @()
  $newService = @()
  foreach ($proc in $all) {
    $procId = [int]$proc.ProcessId
    if (Test-IsProbeProcess -Proc $proc -BeforeSet $beforeSet -Ancestors $ancestors -UnknownDateCounts) {
      $residual += $procId
      continue
    }
    $flagged = Test-CommandLineHas -CommandLine ([string]$proc.CommandLine) -Needle '--print-logs'
    if ([string]$proc.Name -ieq 'opencode.exe' -and -not $flagged -and -not $beforeSet.ContainsKey($procId) -and -not $ancestors.ContainsKey($procId)) {
      # An opencode.exe without --print-logs that appeared since probe start is
      # the background service the client may have started. It is meant to keep
      # running, so it is reported, not counted as leftover.
      $newService += $procId
    }
  }
  return @{ Residual = $residual; NewService = $newService }
}

function Get-RuntimeNames {
  param([string]$Dir)
  # Everything the plugin loads at runtime sits in the plugin root: the
  # TypeScript modules and package.json. Comparing the whole set means a new
  # module cannot be missed.
  if (-not (Test-Path -LiteralPath $Dir -PathType Container)) { return @() }
  return @(Get-ChildItem -LiteralPath $Dir -File | Where-Object { $_.Extension -in @('.ts', '.tsx') -or $_.Name -eq 'package.json' } | ForEach-Object { $_.Name })
}

function Get-DeployedDiff {
  param([string]$Repo, [string]$Deployed)
  $diff = @()
  $names = @(Get-RuntimeNames -Dir $Repo) + @(Get-RuntimeNames -Dir $Deployed)
  $names = @($names | Select-Object -Unique)
  foreach ($n in @($names)) {
    $a = Join-Path $Repo $n
    $b = Join-Path $Deployed $n
    if (-not (Test-Path -LiteralPath $a -PathType Leaf)) { $diff += ($n + " (only in the deployed copy)"); continue }
    if (-not (Test-Path -LiteralPath $b -PathType Leaf)) { $diff += ($n + " (missing from the deployed copy)"); continue }
    if ((Get-FileHash -LiteralPath $a -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $b -Algorithm SHA256).Hash) { $diff += $n }
  }
  return $diff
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
  Write-Output "PROBE FAIL (work dir not found)"
  exit 2
}

if (-not $env:TEMP) { throw "TEMP is not set" }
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
$deployMissing = $false
$deployDiff = @()

try {
  if (-not (Test-Path -LiteralPath $tempDir -PathType Container)) {
    New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
  }
  $env:OC_TASKBAR_PROBE = $probeLog

  $script:t0 = Get-Date

  foreach ($proc in @(Get-CimInstance Win32_Process -Filter "Name='opencode.exe'" -ErrorAction Stop)) {
    $script:before += [int]$proc.ProcessId
  }

  $deployMissing = -not (Test-Path -LiteralPath $PluginDir -PathType Container)
  $deployDiff = @(Get-DeployedDiff -Repo $WorkDir -Deployed $PluginDir)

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
  Write-Output "PROBE FAIL (crashed)"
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
    # The error reasons are upstream response text: report whether there are
    # any, never their content.
    @{ Name = 'quota'; Pattern = 'quota ds=(\S+) glm=(\S+) mm=(\S+) mmPayg=(\S+) mmHost=(\S+) errors=(\S*)'; Kind = 'quota' },
    # The plugin lists the commands in host order, so match the set, not the order.
    # The host may hand the plugin a full id such as "oc-taskbar.statusline"
    # instead of the short name, so do not stop the capture at a dot or dash.
    @{ Name = 'commands'; Pattern = '(?:^|\s)commands ([A-Za-z0-9_.,-]*)'; Kind = 'commands' },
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
        $errorsText = 'errors=-'
        if ($errors -ne '-') { $errorsText = 'errors=present (content not printed)' }
        $outValue = ("ds={0} glm={1} mm={2} mmPayg={3} mmHost={4} {5}" -f $ds, $glm, $mm, $mmPayg, $mmHost, $errorsText)
        $pass = $true
        # A provider in error state means the plugin works and the upstream did not
        # answer: report it, but it is not a plugin load failure. A fetch that throws
        # is logged as "quota fail" and fails the failure-line check below.
        if ($ds -eq 'error' -or $glm -eq 'error' -or $mm -eq 'error' -or $mmPayg -eq 'error' -or $errors -ne '-') {
          $warn = $true
        }
      } elseif ($req.Kind -eq 'commands') {
        $names = @($m.Groups[1].Value.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
        $sorted = (@($names) | Sort-Object -Unique) -join ','
        $outValue = ("{0} listed ({1})" -f $names.Count, $sorted)
        $pass = $true
        foreach ($need in @('statusline', 'quota', 'completed')) {
          if ($names -notcontains $need) { $pass = $false }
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
    # Log lines look like
    #   timestamp=2026-12-23T01:48:02.815Z level=INFO ... component=plugin ... plugins=15
    # with the timestamp in UTC. If the log format ever changes, no line passes
    # the filter and the check fails loudly instead of passing on old lines.
    $pluginLines = @()
    $stampedPluginLines = 0
    foreach ($line in @([regex]::Split($tailText, "\r?\n"))) {
      if ($line.IndexOf('component=plugin', [System.StringComparison]::Ordinal) -lt 0) { continue }
      $tm = [regex]::Match($line, 'timestamp=(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})')
      if (-not $tm.Success) { continue }
      $stampedPluginLines++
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
    } elseif ($stampedPluginLines -eq 0) {
      Write-Check -Kind 'FAIL' -Message 'tui plugins: no plugin line with a timestamp= field in the log tail (log format changed?)'
    } else {
      Write-Check -Kind 'FAIL' -Message 'tui plugins: no plugins= line in plugin reconciliation since probe start'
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
  $res = Get-ResidualState
  if ($res.Residual.Count -eq 0) {
    Write-Check -Kind 'PASS' -Message 'residual processes: 0'
  } else {
    $pidList = (($res.Residual | ForEach-Object { [string]$_ }) -join ',')
    Write-Check -Kind 'FAIL' -Message ("residual processes: {0} (PID {1})" -f $res.Residual.Count, $pidList)
  }
  if ($res.NewService.Count -gt 0) {
    $svcList = (($res.NewService | ForEach-Object { [string]$_ }) -join ',')
    Write-Check -Kind 'WARN' -Message ("{0} opencode.exe process(es) without --print-logs appeared since probe start (PID {1}); the client may have started the background service, which is left running" -f $res.NewService.Count, $svcList)
  }

  # --- deployed copy ---
  if ($deployMissing) {
    Write-Check -Kind 'WARN' -Message ("deployed plugin dir not found: {0}" -f $PluginDir)
  } elseif ($deployDiff.Count -gt 0) {
    Write-Check -Kind 'WARN' -Message ("the probe tests the deployed copy, which differs from the repository in: {0}; run robocopy, restart the TUI and probe again" -f ($deployDiff -join ', '))
  } else {
    $runtimeNames = @(Get-RuntimeNames -Dir $WorkDir | Sort-Object)
    Write-Check -Kind 'PASS' -Message ("deployed copy: {0} runtime files match the repository ({1})" -f $runtimeNames.Count, ($runtimeNames -join ', '))
  }

  $elapsed = ((Get-Date) - $script:t0).TotalSeconds
  $elapsedText = $elapsed.ToString("F1", [System.Globalization.CultureInfo]::InvariantCulture)

  if ($script:hasFail -or $script:hasWarn) {
    Write-Output ("temp files kept: {0};{1};{2}" -f $probeLog, $stdoutFile, $stderrFile)
  } else {
    # The dumps echo session content and are only needed to debug a failure.
    Remove-Item -LiteralPath $stdoutFile, $stderrFile -Force -ErrorAction SilentlyContinue
    Write-Output ("temp files: probe log kept at {0}; stdout and stderr dumps removed (clean pass)" -f $probeLog)
  }
  # Keep the 10 newest probe-<timestamp> sets and delete older ones. The
  # filter only matches files this script wrote (a 25-character tag).
  try {
    $probeFiles = @(Get-ChildItem -LiteralPath $tempDir -File -Filter 'probe-????????-??????-???.*')
    $keepTags = @($probeFiles | ForEach-Object { $_.Name.Substring(0, 25) } | Sort-Object -Unique -Descending | Select-Object -First 10)
    $oldFiles = @($probeFiles | Where-Object { $keepTags -notcontains $_.Name.Substring(0, 25) })
    foreach ($f in $oldFiles) { Remove-Item -LiteralPath $f.FullName -Force -ErrorAction SilentlyContinue }
    if ($oldFiles.Count -gt 0) { Write-Output ("temp files: removed {0} older probe file(s), keeping the 10 newest sets" -f $oldFiles.Count) }
  } catch {
  }
  if ($script:hasFail) {
    Write-Output ("PROBE FAIL ({0}s)" -f $elapsedText)
    $exitCode = 1
  } else {
    Write-Output ("PROBE PASS ({0}s)" -f $elapsedText)
    $exitCode = 0
  }
} catch {
  Write-Output ("[FAIL] probe crashed: {0}" -f (Format-CrashText -ErrorRecord $_))
  Write-Output "PROBE FAIL (crashed)"
  $exitCode = 2
}

exit $exitCode
