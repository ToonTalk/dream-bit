# mb.ps1 - talk to a micro:bit running MicroPython over its USB serial port.
# Needs nothing installed: it uses the serial port class built into .NET.
#
#   .\mb.ps1 -Code "print(1+1)"            run a line of Python on the micro:bit
#   .\mb.ps1 -Run probe.py                 run a local file there (not saved)
#   .\mb.ps1 -Put main.py -Reset           copy a file to the micro:bit and restart it
#   .\mb.ps1 -Get main.py -To old.py        copy a file from the micro:bit, byte for byte
#   .\mb.ps1 -Put old.py -As main.py -Exact copy a file to it byte for byte (line ends untouched)
#   .\mb.ps1 -Listen 20000                 print what the running program says for 20 s
#   .\mb.ps1 -Listen 20000 -Send "p@1000,s@4000"   ...and type 'p' at 1 s, 's' at 4 s
#   .\mb.ps1 -Listen 60000 -Until "is awake"       ...and stop as soon as a line says that
param(
  [string]$Port = 'COM3',
  [string]$Code,
  [string]$Run,
  [string]$Put,
  [string]$As,
  [switch]$Exact,
  [string]$Get,
  [string]$To,
  [switch]$Reset,
  [int]$Listen = 0,
  [string]$Send,
  [string]$Until,
  [int]$Timeout = 10000
)

$ErrorActionPreference = 'Stop'
$sp = New-Object System.IO.Ports.SerialPort $Port, 115200, 'None', 8, 'One'
$sp.DtrEnable = $true
$sp.ReadTimeout = 200
$sp.WriteTimeout = 3000
$latin = [System.Text.Encoding]::GetEncoding(28591)
$utf8 = [System.Text.Encoding]::UTF8
$EOT = [char]4   # a char, so IndexOf compares exactly (as text, .NET ignores control characters)

function Write-Slow([byte[]]$b) {
  # The micro:bit's serial buffer is small, so feed it a little at a time.
  $i = 0
  while ($i -lt $b.Length) {
    $n = [Math]::Min(32, $b.Length - $i)
    $sp.Write($b, $i, $n)
    $i += $n
    Start-Sleep -Milliseconds 12
  }
}

function Read-Until([scriptblock]$done, [int]$ms) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $sb = New-Object System.Text.StringBuilder
  while ($sw.ElapsedMilliseconds -lt $ms) {
    $n = $sp.BytesToRead
    if ($n -gt 0) {
      $buf = New-Object byte[] $n
      $got = $sp.Read($buf, 0, $n)
      [void]$sb.Append($latin.GetString($buf, 0, $got))
      if (& $done $sb.ToString()) { break }
    } else {
      Start-Sleep -Milliseconds 10
    }
  }
  return $sb.ToString()
}

function Enter-Raw {
  $sp.Write([byte[]](13, 3, 3), 0, 3)       # Enter, Ctrl-C, Ctrl-C: stop any program
  Start-Sleep -Milliseconds 400
  $sp.DiscardInBuffer()
  $sp.Write([byte[]](1), 0, 1)              # Ctrl-A: raw mode
  $r = Read-Until { param($s) $s.Contains('raw REPL; CTRL-B to exit') } 3000
  if (-not $r.Contains('raw REPL')) { throw "The micro:bit did not enter raw mode. It said: $r" }
  Start-Sleep -Milliseconds 80
  $sp.DiscardInBuffer()
}

function Exit-Raw {
  $sp.Write([byte[]](2), 0, 1)              # Ctrl-B: back to the friendly prompt
  Start-Sleep -Milliseconds 150
}

function Invoke-Raw([string]$code, [int]$ms = 10000) {
  $code = $code -replace "`r`n", "`n"
  $sp.DiscardInBuffer()
  Write-Slow ($utf8.GetBytes($code))
  $sp.Write([byte[]](4), 0, 1)              # Ctrl-D: run it
  $r = Read-Until {
    param($s)
    $i = $s.IndexOf('OK', [StringComparison]::Ordinal); if ($i -lt 0) { return $false }
    $a = $s.IndexOf($EOT, $i); if ($a -lt 0) { return $false }
    return ($s.IndexOf($EOT, $a + 1) -ge 0)
  } $ms
  $i = $r.IndexOf('OK', [StringComparison]::Ordinal)
  if ($i -lt 0) { throw "No answer from the micro:bit. Got: $r" }
  $a = $r.IndexOf($EOT, $i)
  if ($a -lt 0) { return [pscustomobject]@{ Out = $r.Substring($i + 2); Err = '(timed out)' } }
  $b = $r.IndexOf($EOT, $a + 1)
  if ($b -lt 0) { $b = $r.Length }
  return [pscustomobject]@{
    Out = $r.Substring($i + 2, $a - $i - 2)
    Err = $r.Substring($a + 1, $b - $a - 1)
  }
}

function Show-Result($res) {
  if ($res.Out) { Write-Output ($res.Out.TrimEnd()) }
  if ($res.Err.Trim()) { Write-Output ("PYTHON ERROR: " + $res.Err.Trim()) }
}

function ConvertTo-PyBytes([byte[]]$b, [int]$from, [int]$count) {
  $sb = New-Object System.Text.StringBuilder
  for ($i = $from; $i -lt $from + $count; $i++) {
    $x = $b[$i]
    if ($x -ge 32 -and $x -lt 127 -and $x -ne 39 -and $x -ne 92) { [void]$sb.Append([char]$x) }
    else { [void]$sb.Append(('\x{0:x2}' -f $x)) }
  }
  return "b'" + $sb.ToString() + "'"
}

function Get-Sum([byte[]]$b) {
  $s = 0
  foreach ($x in $b) { $s = (($s * 31) + $x) -band 0xFFFFFF }
  return $s
}

function Get-DeviceSum([string]$name) {
  # Ask the micro:bit for a file's length and checksum: "length sum".
  $check = @"
f=open('$name','rb')
s=0
n=0
while True:
    b=f.read(64)
    if not b:
        break
    n+=len(b)
    for x in b:
        s=(s*31+x)&0xFFFFFF
f.close()
print(n,s)
"@
  $r = Invoke-Raw $check 30000
  return ($r.Out.Trim() + $r.Err.Trim())
}

try {
  $sp.Open()

  if ($Code -or $Run -or $Put -or $Get) {
    Enter-Raw

    if ($Get) {
      $dest = if ($To) { $To } else { $Get }
      $read = @"
f=open('$Get','rb')
while True:
    b=f.read(48)
    if not b:
        break
    print(''.join(['%02x'%x for x in b]))
f.close()
"@
      $r = Invoke-Raw $read 90000
      if ($r.Err.Trim()) { throw "Could not read $Get from the micro:bit: $($r.Err)" }
      $hexText = $r.Out -replace '\s', ''
      $got = New-Object byte[] ([int]($hexText.Length / 2))
      for ($i = 0; $i -lt $got.Length; $i++) { $got[$i] = [Convert]::ToByte($hexText.Substring($i * 2, 2), 16) }
      $want = Get-DeviceSum $Get
      if ("$($got.Length) $(Get-Sum $got)" -ne $want) { throw "Copy of $Get does not match. The micro:bit says '$want', we got '$($got.Length) $(Get-Sum $got)'" }
      [IO.File]::WriteAllBytes($dest, $got)
      Write-Output "Saved $Get to $dest ($($got.Length) bytes), checked."
    }

    if ($Code) { Show-Result (Invoke-Raw $Code $Timeout) }

    if ($Run) { Show-Result (Invoke-Raw ([IO.File]::ReadAllText($Run)) $Timeout) }

    if ($Put) {
      $name = if ($As) { $As } else { Split-Path $Put -Leaf }
      if ($Exact) {
        [byte[]]$bytes = [IO.File]::ReadAllBytes($Put)
      } else {
        $text = [IO.File]::ReadAllText($Put) -replace "`r`n", "`n"
        [byte[]]$bytes = $utf8.GetBytes($text)
      }
      $r = Invoke-Raw "f=open('$name','wb')"
      if ($r.Err.Trim()) { throw "Could not open $name on the micro:bit: $($r.Err)" }
      $chunk = 200
      for ($i = 0; $i -lt $bytes.Length; $i += $chunk) {
        $n = [Math]::Min($chunk, $bytes.Length - $i)
        $r = Invoke-Raw ("f.write(" + (ConvertTo-PyBytes $bytes $i $n) + ")")
        if ($r.Err.Trim()) { throw "Write failed at byte ${i}: $($r.Err)" }
      }
      [void](Invoke-Raw "f.close()")
      $have = Get-DeviceSum $name
      $want = "$($bytes.Length) $(Get-Sum $bytes)"
      if ($have -eq $want) { Write-Output "Copied $name ($($bytes.Length) bytes), checked." }
      else { throw "Copy of $name does not match. Wanted '$want', the micro:bit has '$have'" }
    }

    Exit-Raw
  }

  if ($Reset) {
    $sp.Write([byte[]](13, 3, 3), 0, 3)
    Start-Sleep -Milliseconds 300
    $sp.DiscardInBuffer()
    $sp.Write([byte[]](4), 0, 1)            # Ctrl-D at the prompt: restart and run main.py
    Write-Output "Restarted."
  }

  if ($Listen -gt 0) {
    # Timed keys to send, like "p@1000,s@4000"
    $keys = @()
    if ($Send) {
      foreach ($part in $Send.Split(',')) {
        $kv = $part.Split('@')
        $keys += [pscustomobject]@{ Text = $kv[0]; At = [int]$kv[1]; Sent = $false }
      }
    }
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $line = New-Object System.Text.StringBuilder
    $found = $false
    while ($sw.ElapsedMilliseconds -lt $Listen -and -not $found) {
      foreach ($k in $keys) {
        if (-not $k.Sent -and $sw.ElapsedMilliseconds -ge $k.At) {
          $kb = $latin.GetBytes($k.Text)
          $sp.Write($kb, 0, $kb.Length)
          $k.Sent = $true
          Write-Output ("{0,6:n1}s  >> sent '{1}'" -f ($sw.ElapsedMilliseconds / 1000), $k.Text)
        }
      }
      $n = $sp.BytesToRead
      if ($n -gt 0) {
        $buf = New-Object byte[] $n
        $got = $sp.Read($buf, 0, $n)
        foreach ($ch in $latin.GetString($buf, 0, $got).ToCharArray()) {
          if ($ch -eq "`n") {
            Write-Output ("{0,6:n1}s  {1}" -f ($sw.ElapsedMilliseconds / 1000), $line.ToString().TrimEnd())
            if ($Until -and $line.ToString().Contains($Until)) { $found = $true }
            [void]$line.Clear()
          } elseif ($ch -ne "`r") { [void]$line.Append($ch) }
        }
      } else {
        Start-Sleep -Milliseconds 15
      }
    }
    if ($line.Length -gt 0) { Write-Output ("{0,6:n1}s  {1}" -f ($sw.ElapsedMilliseconds / 1000), $line.ToString()) }
  }
}
finally {
  if ($sp.IsOpen) { $sp.Close() }
}
