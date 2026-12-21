# Screen helper for poe2-prix. One JSON request per line on stdin, one JSON answer per line on
# stdout:
#   {"id":1,"cmd":"game"}  ->  {"id":1,"isGame":true,"x":0,"y":0,"w":2560,"h":1440}
#     Is the foreground window the game? If so, its client area in physical screen pixels.
#     The window's title is compared here and never written out.
#   {"id":2,"cmd":"ocr","file":"...","w":1280,"h":720,"scale":1.5}  ->  {"id":2,"lines":[{"text":"...","words":[["WORD",x,y,w,h]]}],"ms":45}
#     Text in a raw grey image (one byte per pixel), read by Windows OCR. With a scale, the image
#     is enlarged first (small capitals read better when bigger); boxes are in the image's pixels.
# A failed request answers {"id":..,"error":"..."}. At start: {"ready":true,"lang":"en-US"}.
$ErrorActionPreference = 'Stop'
try {
  [Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
  [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
} catch { }

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Wait-Op($op, [type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $task.Wait(-1) | Out-Null
  $task.Result
}
[void][Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics, ContentType = WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public static class PoePrixWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);

  // Bilinear enlargement of a grey image.
  public static byte[] Enlarge(byte[] src, int w, int h, int ow, int oh) {
    var dst = new byte[ow * oh];
    double sx = (double)w / ow, sy = (double)h / oh;
    var x0 = new int[ow]; var x1 = new int[ow]; var tx = new double[ow];
    for (int x = 0; x < ow; x++) {
      double fx = Math.Min(w - 1, Math.Max(0, (x + 0.5) * sx - 0.5));
      x0[x] = (int)fx; x1[x] = Math.Min(w - 1, x0[x] + 1); tx[x] = fx - x0[x];
    }
    for (int y = 0; y < oh; y++) {
      double fy = Math.Min(h - 1, Math.Max(0, (y + 0.5) * sy - 0.5));
      int y0 = (int)fy, y1 = Math.Min(h - 1, y0 + 1), r0 = y0 * w, r1 = y1 * w, o = y * ow;
      double ty = fy - y0;
      for (int x = 0; x < ow; x++) {
        double a = src[r0 + x0[x]] + (src[r0 + x1[x]] - src[r0 + x0[x]]) * tx[x];
        double b = src[r1 + x0[x]] + (src[r1 + x1[x]] - src[r1 + x0[x]]) * tx[x];
        dst[o + x] = (byte)(a + (b - a) * ty + 0.5);
      }
    }
    return dst;
  }
}
"@

function Clean([string]$s) { $s -replace '[\x00-\x1f]', '' }

function Write-Answer($answer) {
  [Console]::Out.WriteLine(($answer | ConvertTo-Json -Compress -Depth 6))
  [Console]::Out.Flush()
}

function Test-Game([IntPtr]$h) {
  $title = New-Object System.Text.StringBuilder 256
  [void][PoePrixWin]::GetWindowText($h, $title, 256)
  if ($title.ToString() -eq 'Path of Exile 2') { return $true }
  [uint32]$procId = 0
  [void][PoePrixWin]::GetWindowThreadProcessId($h, [ref]$procId)
  try { return (Get-Process -Id $procId).ProcessName -like 'PathOfExile*' } catch { return $false }
}

$engine = $null
try {
  $english = [Windows.Globalization.Language]::new('en-US')
  if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($english)) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($english)
  }
  if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
} catch { }
$lang = $null
if ($engine) { $lang = $engine.RecognizerLanguage.LanguageTag }
Write-Answer @{ ready = $true; lang = $lang }

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $id = $null
  try {
    $req = $line | ConvertFrom-Json
    $id = $req.id
    if ($req.cmd -eq 'game') {
      try { [void][PoePrixWin]::SetThreadDpiAwarenessContext([IntPtr]::new(-4)) } catch { } # per monitor v2: physical pixels
      $h = [PoePrixWin]::GetForegroundWindow()
      if ($h -ne [IntPtr]::Zero -and (Test-Game $h)) {
        $rect = New-Object PoePrixWin+RECT
        [void][PoePrixWin]::GetClientRect($h, [ref]$rect)
        $origin = New-Object PoePrixWin+POINT
        [void][PoePrixWin]::ClientToScreen($h, [ref]$origin)
        $answer = @{ id = $id; isGame = $true; x = $origin.X; y = $origin.Y; w = $rect.R; h = $rect.B }
      } else {
        $answer = @{ id = $id; isGame = $false }
      }
    } elseif ($req.cmd -eq 'ocr') {
      if (-not $engine) { throw 'no OCR language installed' }
      $w = [int]$req.w
      $h = [int]$req.h
      $bytes = [IO.File]::ReadAllBytes($req.file)
      if ($bytes.Length -ne $w * $h) { throw "frame is $($bytes.Length) bytes, not $w x $h" }
      $scale = 1.0
      if ($req.scale) { $scale = [double]$req.scale }
      if ($scale -ne 1.0) {
        $ow = [int][math]::Round($w * $scale)
        $oh = [int][math]::Round($h * $scale)
        if ([math]::Max($ow, $oh) -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension) { throw 'image too large to read' }
        $bytes = [PoePrixWin]::Enlarge($bytes, $w, $h, $ow, $oh)
        $w = $ow
        $h = $oh
      }
      $buffer = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($bytes)
      $bitmap = [Windows.Graphics.Imaging.SoftwareBitmap]::CreateCopyFromBuffer(
        $buffer, [Windows.Graphics.Imaging.BitmapPixelFormat]::Gray8, $w, $h)
      try {
        $result = Wait-Op ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
      } finally {
        $bitmap.Dispose()
      }
      $lines = New-Object System.Collections.ArrayList
      foreach ($l in $result.Lines) {
        $words = New-Object System.Collections.ArrayList
        foreach ($wd in $l.Words) {
          $b = $wd.BoundingRect
          [void]$words.Add(@((Clean $wd.Text), [int][math]::Round($b.X / $scale), [int][math]::Round($b.Y / $scale),
            [int][math]::Round($b.Width / $scale), [int][math]::Round($b.Height / $scale)))
        }
        [void]$lines.Add(@{ text = (Clean $l.Text); words = $words })
      }
      $answer = @{ id = $id; lines = $lines; ms = $clock.ElapsedMilliseconds }
    } else {
      $answer = @{ id = $id; error = 'unknown command' }
    }
  } catch {
    $answer = @{ id = $id; error = (Clean $_.Exception.Message) }
  }
  Write-Answer $answer
}
