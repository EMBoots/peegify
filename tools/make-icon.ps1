# Draws the Peegify icon (the Peeg logo on a purple-to-green record) and writes peegify.ico, icon.png and the installer's pictures.
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot
$logo = [Drawing.Image]::FromFile("$root\src\ui\img\peeg-logo.png")
function Draw([int]$n) {
  $b = New-Object Drawing.Bitmap $n, $n
  $g = [Drawing.Graphics]::FromImage($b); $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
  $p = New-Object Drawing.Drawing2D.GraphicsPath; $p.AddEllipse(0, 0, $n - 1, $n - 1)
  $f = New-Object Drawing.Drawing2D.PathGradientBrush $p
  $f.CenterColor = [Drawing.Color]::FromArgb(150, 0, 230); $f.SurroundColors = @([Drawing.Color]::FromArgb(58, 160, 6))
  $g.FillPath($f, $p)
  if ($n -ge 32) { foreach ($r in .47, .43, .39, .35) {
    $pen = New-Object Drawing.Pen ([Drawing.Color]::FromArgb(60, 0, 0, 0)), ([single][Math]::Max(1, $n / 110)); $d = $n * $r * 2
    $g.DrawEllipse($pen, [single](($n - $d) / 2), [single](($n - $d) / 2), [single]$d, [single]$d) } }
  $s = $n * $(if ($n -lt 32) { .86 } else { .74 }); $g.DrawImage($logo, [single](($n - $s) / 2), [single](($n - $s) / 2), [single]$s, [single]$s)
  $g.Dispose(); $b
}
$sizes = 16, 20, 24, 32, 40, 48, 64, 128, 256
$pngs = foreach ($n in $sizes) { $m = New-Object IO.MemoryStream; $b = Draw $n; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); $b.Dispose(); , $m.ToArray() }
$w = New-Object IO.BinaryWriter ([IO.File]::Create("$root\src\host\peegify.ico"))
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count); $off = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) { $n = $sizes[$i] % 256
  $w.Write([byte]$n); $w.Write([byte]$n); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$off); $off += $pngs[$i].Length }
$pngs | ForEach-Object { $w.Write([byte[]]$_) }; $w.Close()
$b = Draw 256; $b.Save("$root\src\ui\img\icon.png"); $b.Dispose()
foreach ($p in @(55, 'small.bmp'), @(110, 'small-2x.bmp')) {
  $b = New-Object Drawing.Bitmap $p[0], $p[0]; $g = [Drawing.Graphics]::FromImage($b); $g.Clear([Drawing.Color]::White)
  $i = Draw $p[0]; $g.DrawImage($i, 0, 0, $p[0], $p[0]); $g.Dispose(); $i.Dispose()
  $c = $b.Clone((New-Object Drawing.Rectangle 0, 0, $p[0], $p[0]), [Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $c.Save("$root\installer\$($p[1])", [Drawing.Imaging.ImageFormat]::Bmp); $c.Dispose(); $b.Dispose()
}
