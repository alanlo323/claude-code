$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function Clear-EdgeBackground([Drawing.Bitmap]$bitmap) {
    $rect = New-Object Drawing.Rectangle 0, 0, $bitmap.Width, $bitmap.Height
    $data = $bitmap.LockBits($rect, [Drawing.Imaging.ImageLockMode]::ReadWrite, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
    try {
        $count = [Math]::Abs($data.Stride) * $bitmap.Height
        $bytes = New-Object byte[] $count
        [Runtime.InteropServices.Marshal]::Copy($data.Scan0, $bytes, 0, $count)
        $width = $bitmap.Width
        $height = $bitmap.Height
        $stride = $data.Stride
        $visited = New-Object 'bool[]' ($width * $height)
        $queue = New-Object 'System.Collections.Generic.Queue[int]'
        $queue.Enqueue(0)
        $queue.Enqueue($width - 1)
        $queue.Enqueue(($height - 1) * $width)
        $queue.Enqueue(($height - 1) * $width + $width - 1)
        while ($queue.Count -gt 0) {
            $index = $queue.Dequeue()
            if ($index -lt 0 -or $index -ge $visited.Length -or $visited[$index]) { continue }
            $visited[$index] = $true
            $x = $index % $width
            $y = [int][Math]::Floor($index / $width)
            $pixel = $y * $stride + $x * 4
            $max = [Math]::Max($bytes[$pixel], [Math]::Max($bytes[$pixel + 1], $bytes[$pixel + 2]))
            if ($max -gt 28) { continue }
            $bytes[$pixel + 3] = 0
            if ($x -gt 0) { $queue.Enqueue($index - 1) }
            if ($x + 1 -lt $width) { $queue.Enqueue($index + 1) }
            if ($y -gt 0) { $queue.Enqueue($index - $width) }
            if ($y + 1 -lt $height) { $queue.Enqueue($index + $width) }
        }
        for ($pass = 0; $pass -lt 3; $pass++) {
            for ($y = 0; $y -lt $height; $y++) {
                for ($x = 0; $x -lt $width; $x++) {
                    $pixel = $y * $stride + $x * 4
                    if ($bytes[$pixel + 3] -eq 0) { continue }
                    $max = [Math]::Max($bytes[$pixel], [Math]::Max($bytes[$pixel + 1], $bytes[$pixel + 2]))
                    if ($max -gt 48) { continue }
                    $left = $pixel - 1
                    $right = $pixel + 7
                    $up = $pixel - $stride + 3
                    $down = $pixel + $stride + 3
                    $touchesTransparent = ($x -gt 0 -and $bytes[$left] -eq 0) -or
                        ($x + 1 -lt $width -and $bytes[$right] -eq 0) -or
                        ($y -gt 0 -and $bytes[$up] -eq 0) -or
                        ($y + 1 -lt $height -and $bytes[$down] -eq 0)
                    if ($touchesTransparent) { $bytes[$pixel + 3] = 0 }
                }
            }
        }
        [Runtime.InteropServices.Marshal]::Copy($bytes, 0, $data.Scan0, $count)
    } finally {
        $bitmap.UnlockBits($data)
    }
}

$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$package = Get-Content -LiteralPath (Join-Path $repo 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$version = ([string]$package.version) -replace '[^0-9.].*$', ''
$parts = @($version.Split('.') | Where-Object { $_ -ne '' })
while ($parts.Count -lt 4) { $parts += '0' }
if ($parts.Count -gt 4) { $parts = $parts[0..3] }
foreach ($part in $parts) { if ($part -notmatch '^\d+$') { throw "package.json version cannot become an assembly version: $($package.version)" } }
$assemblyVersion = $parts -join '.'

$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw '.NET Framework x64 compiler was not found.' }

$work = Join-Path ([IO.Path]::GetTempPath()) ("ccb-launcher-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work -Force | Out-Null
try {
    $png = Join-Path $PSScriptRoot '../windows-desktop/RealAgentic.png'
    $source = [Drawing.Image]::FromFile((Resolve-Path -LiteralPath $png))
    try {
        $cleared = New-Object Drawing.Bitmap $source.Width, $source.Height, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $canvas = [Drawing.Graphics]::FromImage($cleared)
        $canvas.Clear([Drawing.Color]::Transparent)
        $canvas.DrawImage($source, 0, 0, $source.Width, $source.Height)
        $canvas.Dispose()
        Clear-EdgeBackground $cleared

        $frames = New-Object 'System.Collections.Generic.List[byte[]]'
        $sizes = @(16, 24, 32, 48, 64, 128, 256)
        foreach ($size in $sizes) {
            $bitmap = New-Object Drawing.Bitmap $size, $size, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
            $graphics = [Drawing.Graphics]::FromImage($bitmap)
            $graphics.Clear([Drawing.Color]::Transparent)
            $graphics.CompositingMode = [Drawing.Drawing2D.CompositingMode]::SourceOver
            $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $graphics.DrawImage($cleared, (New-Object Drawing.Rectangle 0, 0, $size, $size))
            $graphics.Dispose()
            $stream = New-Object IO.MemoryStream
            $bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
            $frames.Add($stream.ToArray())
            $stream.Dispose()
            $bitmap.Dispose()
        }
        $cleared.Dispose()
    } finally { $source.Dispose() }

    $icon = Join-Path $work 'ClaudeCode.ico'
    $file = [IO.File]::Create($icon)
    $writer = New-Object IO.BinaryWriter $file
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    for ($index = 0; $index -lt $sizes.Count; $index++) {
        $dimension = if ($sizes[$index] -eq 256) { 0 } else { $sizes[$index] }
        $writer.Write([byte]$dimension)
        $writer.Write([byte]$dimension)
        $writer.Write([byte]0)
        $writer.Write([byte]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([uint32]$frames[$index].Length)
        $writer.Write([uint32]$offset)
        $offset += $frames[$index].Length
    }
    foreach ($frame in $frames) { $writer.Write([byte[]]$frame) }
    $writer.Dispose()
    $file.Dispose()

    @"
using System.Reflection;
[assembly: AssemblyVersion("$assemblyVersion")]
[assembly: AssemblyFileVersion("$assemblyVersion")]
[assembly: AssemblyInformationalVersion("$($package.version)")]
"@ | Set-Content -LiteralPath (Join-Path $work 'AssemblyInfo.cs') -Encoding ASCII

    $output = Join-Path $repo 'Claude Code.exe'
    & $compiler /nologo /target:exe /platform:x64 /optimize+ /codepage:65001 `
        ('/out:' + $output) `
        ('/win32icon:' + $icon) `
        ('/win32manifest:' + (Join-Path $PSScriptRoot 'app.manifest')) `
        (Join-Path $PSScriptRoot 'DevLauncher.cs') `
        (Join-Path $work 'AssemblyInfo.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Claude Code compilation failed.' }
    & $output --install
    if ($LASTEXITCODE -ne 0) { throw 'Claude Code registration failed.' }
    Write-Output "Built $output"
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
