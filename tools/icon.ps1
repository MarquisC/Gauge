# Draw the same dial as the browser icon at a resolution suitable for the taskbar.
Add-Type -AssemblyName System.Drawing
$bitmap = [Drawing.Bitmap]::new(128,128)
$g = [Drawing.Graphics]::FromImage($bitmap)
$g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
$purple = [Drawing.ColorTranslator]::FromHtml('#6746ea')
$g.FillEllipse([Drawing.SolidBrush]::new($purple), 0, 0, 128, 128)
$pen = [Drawing.Pen]::new([Drawing.Color]::White, 11)
$pen.StartCap = $pen.EndCap = [Drawing.Drawing2D.LineCap]::Round
$g.DrawArc($pen, 24, 28, 80, 80, 145, 250)
$g.DrawLine($pen, 63, 70, 82, 52)
$g.FillEllipse([Drawing.Brushes]::White, 53, 60, 20, 20)
$png = [IO.MemoryStream]::new()
$bitmap.Save($png,[Drawing.Imaging.ImageFormat]::Png)
$writer = [IO.BinaryWriter]::new([IO.File]::Create("$PSScriptRoot\..\build\Gauge.ico"))
try {
    $writer.Write([byte[]](0,0,1,0,1,0,128,128,0,0,1,0,32,0))
    $writer.Write([int]$png.Length)
    $writer.Write([int]22)
    $writer.Write($png.ToArray())
} finally {
    $writer.Dispose()
    $png.Dispose()
    $pen.Dispose()
    $g.Dispose()
    $bitmap.Dispose()
}
