param(
  [Parameter(Mandatory = $true)][string]$HeaderKeyArt,
  [Parameter(Mandatory = $true)][string]$ThumbKeyArt
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$Root = Split-Path -Parent $PSScriptRoot
$PortfolioDir = Join-Path $Root "portfolio"
$RendersDir = Join-Path $PortfolioDir "renders"
New-Item -ItemType Directory -Force -Path $PortfolioDir | Out-Null

function New-Color([int]$a, [int]$r, [int]$g, [int]$b) {
  return [System.Drawing.Color]::FromArgb($a, $r, $g, $b)
}

function New-RoundedRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function Draw-CoverImage([System.Drawing.Graphics]$g, [System.Drawing.Image]$img, [int]$targetW, [int]$targetH) {
  $srcRatio = $img.Width / [double]$img.Height
  $dstRatio = $targetW / [double]$targetH
  if ($srcRatio -gt $dstRatio) {
    $cropH = $img.Height
    $cropW = [int][Math]::Round($cropH * $dstRatio)
    $cropX = [int][Math]::Floor(($img.Width - $cropW) / 2.0)
    $cropY = 0
  } else {
    $cropW = $img.Width
    $cropH = [int][Math]::Round($cropW / $dstRatio)
    $cropX = 0
    $cropY = [int][Math]::Floor(($img.Height - $cropH) / 2.0)
  }
  $destRect = New-Object System.Drawing.Rectangle 0, 0, $targetW, $targetH
  $srcRect = New-Object System.Drawing.Rectangle $cropX, $cropY, $cropW, $cropH
  $g.DrawImage($img, $destRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
}

function Draw-ContainImage([System.Drawing.Graphics]$g, [string]$imgPath, [float]$x, [float]$y, [float]$w, [float]$h) {
  if (-not (Test-Path $imgPath)) { return }
  $img = [System.Drawing.Image]::FromFile($imgPath)
  try {
    $scale = [Math]::Min($w / [double]$img.Width, $h / [double]$img.Height)
    $dw = [float]($img.Width * $scale)
    $dh = [float]($img.Height * $scale)
    $dx = [float]($x + ($w - $dw) / 2.0)
    $dy = [float]($y + ($h - $dh) / 2.0)
    $g.DrawImage($img, $dx, $dy, $dw, $dh)
  } finally {
    $img.Dispose()
  }
}

function Draw-Pill([System.Drawing.Graphics]$g, [string]$text, [float]$x, [float]$y, [System.Drawing.Font]$font, [System.Drawing.Color]$borderColor, [System.Drawing.Color]$textColor) {
  $sz = $g.MeasureString($text, $font)
  $pw = [float]($sz.Width + 24)
  $ph = 34
  $path = New-RoundedRectPath $x $y $pw $ph 8
  $fill = New-Object System.Drawing.SolidBrush (New-Color 205 16 14 30)
  $pen = New-Object System.Drawing.Pen $borderColor, 1.5
  $tb = New-Object System.Drawing.SolidBrush $textColor
  $g.FillPath($fill, $path)
  $g.DrawPath($pen, $path)
  $g.DrawString($text, $font, $tb, ($x + 12), ($y + 7))
  $fill.Dispose(); $pen.Dispose(); $tb.Dispose(); $path.Dispose()
  return ($pw + 12)
}

function New-StudioBackdrop([int]$w, [int]$h) {
  $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

  $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Point 0, 0), (New-Object System.Drawing.Point $w, $h), (New-Color 255 11 9 22), (New-Color 255 20 14 38)
  $g.FillRectangle($bgBrush, 0, 0, $w, $h)
  $bgBrush.Dispose()

  # Subtle studio grid lines
  $gridPen = New-Object System.Drawing.Pen (New-Color 18 135 110 220), 1
  for ($gx = 0; $gx -lt $w; $gx += 48) { $g.DrawLine($gridPen, $gx, 0, $gx, $h) }
  for ($gy = 0; $gy -lt $h; $gy += 48) { $g.DrawLine($gridPen, 0, $gy, $w, $gy) }
  $gridPen.Dispose()

  # Top accent bar
  $topBar = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Point 0, 0), (New-Object System.Drawing.Point $w, 0), (New-Color 255 80 225 255), (New-Color 255 168 85 247)
  $g.FillRectangle($topBar, 0, 0, $w, 5)
  $topBar.Dispose()

  return @{ Bitmap = $bmp; Graphics = $g }
}

# ==============================================================================
# 1. HEADER IMAGE (1920x1080)
# ==============================================================================
$headerBmp = New-Object System.Drawing.Bitmap 1920, 1080, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$hg = [System.Drawing.Graphics]::FromImage($headerBmp)
$hg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$hg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$hg.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

$hSrc = [System.Drawing.Image]::FromFile($HeaderKeyArt)
try {
  Draw-CoverImage $hg $hSrc 1920 1080
} finally {
  $hSrc.Dispose()
}

# Left & bottom gradient scrims for crisp readable typography
$leftScrim = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Point 0, 0), (New-Object System.Drawing.Point 1150, 0), (New-Color 225 10 8 22), (New-Color 0 10 8 22)
$leftScrim.WrapMode = [System.Drawing.Drawing2D.WrapMode]::TileFlipXY
$hg.FillRectangle($leftScrim, 0, 0, 1148, 1080)
$leftScrim.Dispose()

$botScrim = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Point 0, 680), (New-Object System.Drawing.Point 0, 1080), (New-Color 0 8 6 18), (New-Color 220 8 6 18)
$botScrim.WrapMode = [System.Drawing.Drawing2D.WrapMode]::TileFlipXY
$hg.FillRectangle($botScrim, 0, 682, 1920, 398)
$botScrim.Dispose()

$fontBadge = New-Object System.Drawing.Font "Segoe UI", 14, ([System.Drawing.FontStyle]::Bold)
$fontTitle = New-Object System.Drawing.Font "Segoe UI", 76, ([System.Drawing.FontStyle]::Bold)
$fontSub   = New-Object System.Drawing.Font "Segoe UI", 22, ([System.Drawing.FontStyle]::Bold)
$fontDesc  = New-Object System.Drawing.Font "Segoe UI", 17, ([System.Drawing.FontStyle]::Regular)

$px = 86.0
$px += Draw-Pill $hg "MINECRAFT BEDROCK 1.21.120+  •  v1.0.0" $px 640 $fontBadge (New-Color 255 110 240 255) (New-Color 255 180 248 255)

$shadowBrush = New-Object System.Drawing.SolidBrush (New-Color 210 0 0 0)
$whiteBrush  = New-Object System.Drawing.SolidBrush (New-Color 255 255 255 255)
$cyanBrush   = New-Object System.Drawing.SolidBrush (New-Color 255 120 240 255)
$mutedBrush  = New-Object System.Drawing.SolidBrush (New-Color 235 218 222 240)

$hg.DrawString("RIFT DELVERS", $fontTitle, $shadowBrush, 86, 692)
$hg.DrawString("RIFT DELVERS", $fontTitle, $whiteBrush, 82, 688)
$hg.DrawString("CO-OP ROGUELITE DUNGEON & RISK/REWARD EXTRACTION ADD-ON", $fontSub, $cyanBrush, 88, 804)
$hg.DrawString("Instanced Sky Arenas  •  9-Relic Synergy Matrix  •  2-Phase Void Warden Boss  •  Sneak-to-Revive", $fontDesc, $mutedBrush, 88, 852)

$pillX = 88.0
$pillX += Draw-Pill $hg "TYPESCRIPT + @MINECRAFT/SERVER 2.12.0" $pillX 914 $fontBadge (New-Color 220 168 85 247) (New-Color 255 232 210 255)
$pillX += Draw-Pill $hg "CUSTOM COMPONENTS V2" $pillX 914 $fontBadge (New-Color 220 90 225 255) (New-Color 255 205 250 255)
$pillX += Draw-Pill $hg "1-4 PLAYERS DROP-IN" $pillX 914 $fontBadge (New-Color 220 245 180 65) (New-Color 255 255 225 140)

$shadowBrush.Dispose(); $whiteBrush.Dispose(); $cyanBrush.Dispose(); $mutedBrush.Dispose()
$fontBadge.Dispose(); $fontTitle.Dispose(); $fontSub.Dispose(); $fontDesc.Dispose()
$hg.Dispose()
$headerBmp.Save((Join-Path $PortfolioDir "header_1920x1080.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$headerBmp.Dispose()

# ==============================================================================
# 2. THUMBNAIL IMAGE (500x500)
# ==============================================================================
$thumbBmp = New-Object System.Drawing.Bitmap 500, 500, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$tg = [System.Drawing.Graphics]::FromImage($thumbBmp)
$tg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$tg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$tg.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

$tSrc = [System.Drawing.Image]::FromFile($ThumbKeyArt)
try {
  Draw-CoverImage $tg $tSrc 500 500
} finally {
  $tSrc.Dispose()
}

$tScrim = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Point 0, 290), (New-Object System.Drawing.Point 0, 500), (New-Color 0 10 8 22), (New-Color 235 10 8 22)
$tScrim.WrapMode = [System.Drawing.Drawing2D.WrapMode]::TileFlipXY
$tg.FillRectangle($tScrim, 0, 292, 500, 208)
$tScrim.Dispose()

$tFontTitle = New-Object System.Drawing.Font "Segoe UI", 34, ([System.Drawing.FontStyle]::Bold)
$tFontSub   = New-Object System.Drawing.Font "Segoe UI", 12, ([System.Drawing.FontStyle]::Bold)
$sfCenter = New-Object System.Drawing.StringFormat
$sfCenter.Alignment = [System.Drawing.StringAlignment]::Center

$tsb = New-Object System.Drawing.SolidBrush (New-Color 220 0 0 0)
$twb = New-Object System.Drawing.SolidBrush (New-Color 255 255 255 255)
$tcb = New-Object System.Drawing.SolidBrush (New-Color 255 115 242 255)

$tg.DrawString("RIFT DELVERS", $tFontTitle, $tsb, 252, 382, $sfCenter)
$tg.DrawString("RIFT DELVERS", $tFontTitle, $twb, 250, 380, $sfCenter)
$tg.DrawString("CO-OP ROGUELITE ADD-ON  •  v1.0.0", $tFontSub, $tcb, 250, 444, $sfCenter)

$borderBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Point 0, 0), (New-Object System.Drawing.Point 500, 500), (New-Color 255 100 240 255), (New-Color 255 170 70 255)
$borderPen = New-Object System.Drawing.Pen $borderBrush, 6
$tg.DrawRectangle($borderPen, 3, 3, 494, 494)

$borderPen.Dispose(); $borderBrush.Dispose(); $tsb.Dispose(); $twb.Dispose(); $tcb.Dispose()
$tFontTitle.Dispose(); $tFontSub.Dispose(); $sfCenter.Dispose()
$tg.Dispose()
$thumbBmp.Save((Join-Path $PortfolioDir "thumbnail_500x500.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$thumbBmp.Dispose()

# ==============================================================================
# 3. SHOWCASE: CUSTOM ENTITIES & V2 BLOCKS (1920x1080)
# ==============================================================================
$ctxM = New-StudioBackdrop 1920 1080
$mg = $ctxM.Graphics

$fH1 = New-Object System.Drawing.Font "Segoe UI", 30, ([System.Drawing.FontStyle]::Bold)
$fH2 = New-Object System.Drawing.Font "Segoe UI", 14, ([System.Drawing.FontStyle]::Bold)
$fCardTitle = New-Object System.Drawing.Font "Segoe UI", 16, ([System.Drawing.FontStyle]::Bold)
$fCardSub   = New-Object System.Drawing.Font "Segoe UI", 11.5, ([System.Drawing.FontStyle]::Regular)
$fFoot      = New-Object System.Drawing.Font "Segoe UI", 12, ([System.Drawing.FontStyle]::Bold)
$sfC = New-Object System.Drawing.StringFormat
$sfC.Alignment = [System.Drawing.StringAlignment]::Center

$bWhite = New-Object System.Drawing.SolidBrush (New-Color 255 248 248 255)
$bCyan  = New-Object System.Drawing.SolidBrush (New-Color 255 110 240 255)
$bMuted = New-Object System.Drawing.SolidBrush (New-Color 255 186 184 214)

$mg.DrawString("RIFT DELVERS  —  CUSTOM LOW-POLY ENTITIES & V2 BLOCKS", $fH1, $bWhite, 64, 34)
$mg.DrawString("Direct 3D software renders of packs/RP/models/entity/*.geo.json & UV-aligned PNG textures (Blockbench compatible)", $fH2, $bCyan, 66, 92)

$entities = @(
  @{ Img = "void_warden_p1.png"; Title = "Void Warden (Phase 1)"; Sub = "180-390 HP • Boss FSM • 128x128 UV"; Color = (New-Color 255 168 85 247) },
  @{ Img = "void_warden_p2.png"; Title = "Void Warden (Phase 2)"; Sub = "Enraged Skin • 70% Barrier • Void Nova"; Color = (New-Color 255 244 63 94) },
  @{ Img = "rift_stalker.png";   Title = "Rift Stalker";          Sub = "24 HP • Speed 0.34 • Shadow Assassin"; Color = (New-Color 255 56 189 248) },
  @{ Img = "rift_sentinel.png";  Title = "Rift Sentinel";         Sub = "36 HP • KB Res 0.7 • Arcane Construct"; Color = (New-Color 255 129 140 248) },
  @{ Img = "void_crystal.png";   Title = "Void Crystal (Entity)"; Sub = "25 HP • Weak-Point Shield Tether"; Color = (New-Color 255 232 121 249) }
)

$cardW = 342
$gap = 20
$startX = 64
$topY = 148
$topH = 490

for ($i = 0; $i -lt $entities.Count; $i++) {
  $e = $entities[$i]
  $cx = $startX + $i * ($cardW + $gap)
  $path = New-RoundedRectPath $cx $topY $cardW $topH 14
  $cardFill = New-Object System.Drawing.SolidBrush (New-Color 225 20 16 38)
  $cardPen  = New-Object System.Drawing.Pen $e.Color, 2
  $mg.FillPath($cardFill, $path)
  $mg.DrawPath($cardPen, $path)
  $cardFill.Dispose(); $cardPen.Dispose(); $path.Dispose()

  Draw-ContainImage $mg (Join-Path $RendersDir $e.Img) ($cx + 16) ($topY + 18) ($cardW - 32) ($topH - 115)
  $mg.DrawString($e.Title, $fCardTitle, $bWhite, ($cx + $cardW / 2), ($topY + $topH - 82), $sfC)
  $mg.DrawString($e.Sub, $fCardSub, $bMuted, ($cx + $cardW / 2), ($topY + $topH - 46), $sfC)
}

$blocks = @(
  @{ Img = "block_rift_anchor.png";       Title = "rd:rift_anchor";       Sub = "Overworld Instancing • V2 Block"; Color = (New-Color 255 96 235 255) },
  @{ Img = "block_relic_pedestal.png";    Title = "rd:relic_pedestal";    Sub = "In-Arena Draft • V2 Block"; Color = (New-Color 255 125 211 252) },
  @{ Img = "block_extraction_shrine.png"; Title = "rd:extraction_shrine"; Sub = "1x vs 3x Vote • V2 Block"; Color = (New-Color 255 251 191 36) },
  @{ Img = "block_void_crystal.png";      Title = "rd:void_crystal";      Sub = "Room 2 Conduit • V2 Block"; Color = (New-Color 255 217 70 239) },
  @{ Img = "item_rift_codex.png";         Title = "rd:rift_codex";        Sub = "FTUE & Status • V2 Item"; Color = (New-Color 255 167 139 250) }
)

$botY = 670
$botH = 328
for ($i = 0; $i -lt $blocks.Count; $i++) {
  $b = $blocks[$i]
  $cx = $startX + $i * ($cardW + $gap)
  $path = New-RoundedRectPath $cx $botY $cardW $botH 14
  $cardFill = New-Object System.Drawing.SolidBrush (New-Color 225 18 15 34)
  $cardPen  = New-Object System.Drawing.Pen $b.Color, 2
  $mg.FillPath($cardFill, $path)
  $mg.DrawPath($cardPen, $path)
  $cardFill.Dispose(); $cardPen.Dispose(); $path.Dispose()

  Draw-ContainImage $mg (Join-Path $RendersDir $b.Img) ($cx + 66) ($botY + 18) ($cardW - 132) 205
  $mg.DrawString($b.Title, $fCardTitle, $bWhite, ($cx + $cardW / 2), ($botY + $botH - 78), $sfC)
  $mg.DrawString($b.Sub, $fCardSub, $bMuted, ($cx + $cardW / 2), ($botY + $botH - 44), $sfC)
}

$mg.DrawString("NON-DESTRUCTIVE ADD-ON  •  NO PLAYER.JSON OVERRIDE  •  FORMAT_VERSION 1.21.90 / 1.21.50  •  319/319 QA CHECKS PASSED", $fFoot, $bCyan, 960, 1026, $sfC)

$bWhite.Dispose(); $bCyan.Dispose(); $bMuted.Dispose(); $sfC.Dispose()
$fH1.Dispose(); $fH2.Dispose(); $fCardTitle.Dispose(); $fCardSub.Dispose(); $fFoot.Dispose()
$mg.Dispose()
$ctxM.Bitmap.Save((Join-Path $PortfolioDir "showcase_models_1920x1080.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$ctxM.Bitmap.Dispose()

# ==============================================================================
# 4. SHOWCASE: SYSTEMS, RELICS & BOSS ARCHITECTURE (1920x1080)
# ==============================================================================
$ctxS = New-StudioBackdrop 1920 1080
$sg = $ctxS.Graphics

$fS_H1   = New-Object System.Drawing.Font "Segoe UI", 30, ([System.Drawing.FontStyle]::Bold)
$fS_H2   = New-Object System.Drawing.Font "Segoe UI", 14, ([System.Drawing.FontStyle]::Bold)
$fS_Pan  = New-Object System.Drawing.Font "Segoe UI", 17, ([System.Drawing.FontStyle]::Bold)
$fS_Body = New-Object System.Drawing.Font "Segoe UI", 12.5, ([System.Drawing.FontStyle]::Regular)
$fS_Bold = New-Object System.Drawing.Font "Segoe UI", 13, ([System.Drawing.FontStyle]::Bold)
$sfCenterS = New-Object System.Drawing.StringFormat
$sfCenterS.Alignment = [System.Drawing.StringAlignment]::Center

$sbW = New-Object System.Drawing.SolidBrush (New-Color 255 248 248 255)
$sbC = New-Object System.Drawing.SolidBrush (New-Color 255 110 240 255)
$sbM = New-Object System.Drawing.SolidBrush (New-Color 255 205 204 232)
$sbG = New-Object System.Drawing.SolidBrush (New-Color 255 110 231 183)
$sbR = New-Object System.Drawing.SolidBrush (New-Color 255 251 113 133)
$sbA = New-Object System.Drawing.SolidBrush (New-Color 255 251 191 36)

$sg.DrawString("RIFT DELVERS  —  SYSTEMS DESIGN & TECHNICAL ARCHITECTURE", $fS_H1, $sbW, 64, 34)
$sg.DrawString("50/50 Gameplay Engineering & Game Design Vertical Slice  •  Script API 2.12.0  •  Co-op Survival Drop-In (1-4 Players)", $fS_H2, $sbC, 66, 92)

function Draw-Panel([System.Drawing.Graphics]$g, [float]$x, [float]$y, [float]$w, [float]$h, [string]$title, [System.Drawing.Color]$borderCol) {
  $p = New-RoundedRectPath $x $y $w $h 14
  $fb = New-Object System.Drawing.SolidBrush (New-Color 225 18 15 35)
  $dp = New-Object System.Drawing.Pen $borderCol, 2
  $g.FillPath($fb, $p)
  $g.DrawPath($dp, $p)
  $fb.Dispose(); $dp.Dispose(); $p.Dispose()

  $tb = New-Object System.Drawing.SolidBrush $borderCol
  $g.DrawString($title, $fS_Pan, $tb, ($x + 22), ($y + 18))
  $tb.Dispose()
}

# Panel 1: Top Gameplay Loop (64, 146, 1792, 235)
Draw-Panel $sg 64 146 1792 235 "1. CORE 5-8 MINUTE EXTRACTION LOOP" (New-Color 255 110 240 255)
$nodes = @(
  @{ T = "RIFT ANCHOR"; S = "Overworld Sky Arena`nY=290 (1-4 Players)"; C = (New-Color 255 110 240 255) },
  @{ T = "ROOM 1: WAVE"; S = "Vanguard Wave`n+8 Rift Shards"; C = (New-Color 255 168 85 247) },
  @{ T = "RELIC PEDESTAL"; S = "Draft 1 of 3 Relics`n(45s Intermission)"; C = (New-Color 255 56 189 248) },
  @{ T = "ROOM 2: CONDUITS"; S = "Shatter 3 Crystals`nVoid Collapse (+11)"; C = (New-Color 255 217 70 239) },
  @{ T = "ROOM 3: SURGE"; S = "Elites + 3x3 Magma`nTotal: 33 Shards"; C = (New-Color 255 251 113 133) },
  @{ T = "EXTRACTION SHRINE"; S = "Extract Safe (1x)`nOR Boss Fight (3x)"; C = (New-Color 255 251 191 36) }
)
$nw = 262; $nh = 132; $ngap = 32; $nx0 = 92; $ny0 = 216
for ($i = 0; $i -lt $nodes.Count; $i++) {
  $nd = $nodes[$i]
  $nx = $nx0 + $i * ($nw + $ngap)
  $np = New-RoundedRectPath $nx $ny0 $nw $nh 10
  $nfill = New-Object System.Drawing.SolidBrush (New-Color 235 28 24 52)
  $npen  = New-Object System.Drawing.Pen $nd.C, 2
  $sg.FillPath($nfill, $np)
  $sg.DrawPath($npen, $np)
  $nfill.Dispose(); $npen.Dispose(); $np.Dispose()

  $nb = New-Object System.Drawing.SolidBrush $nd.C
  $sg.DrawString($nd.T, $fS_Bold, $nb, ($nx + $nw / 2), ($ny0 + 20), $sfCenterS)
  $sg.DrawString($nd.S, $fS_Body, $sbM, ($nx + $nw / 2), ($ny0 + 58), $sfCenterS)
  $nb.Dispose()

  if ($i -lt $nodes.Count - 1) {
    $arrowPen = New-Object System.Drawing.Pen (New-Color 230 130 235 255), 3
    $arrowPen.EndCap = [System.Drawing.Drawing2D.LineCap]::ArrowAnchor
    $ax1 = $nx + $nw + 4
    $ax2 = $nx + $nw + $ngap - 4
    $ay  = $ny0 + $nh / 2
    $sg.DrawLine($arrowPen, $ax1, $ay, $ax2, $ay)
    $arrowPen.Dispose()
  }
}

# Panel 2: Bottom-Left 9-Relic Matrix (64, 410, 620, 595)
Draw-Panel $sg 64 410 620 595 "2. 9-RELIC SYNERGY MATRIX (PHASE 2)" (New-Color 255 56 189 248)
$relicGroups = @(
  @{ Tree = "STORM ARCHETYPE"; Color = (New-Color 255 56 189 248); Y = 472; Items = @(
      "• Chain Spark: 3rd hit arcs 50% dmg (min 4) to 2 foes & tags Shocked",
      "• Static Rush: Speed II (3s) on Spark, or 5th hit fallback (6s CD)",
      "• Storm Siphon: Killing a Shocked foe restores +4 HP (capped)"
  )},
  @{ Tree = "FROST ARCHETYPE"; Color = (New-Color 255 103 232 249); Y = 645; Items = @(
      "• Rime Edge: Hits apply Slowness II (2.5s) & tag Chilled",
      "• Shatter Core: +40% dmg to Chilled foes + 3.5b AoE burst (2s CD)",
      "• Glacial Ward: <=50% HP triggers 5b Slowness III pulse (15s CD)"
  )},
  @{ Tree = "BERSERK ARCHETYPE"; Color = (New-Color 255 251 113 133); Y = 818; Items = @(
      "• Blood Pact: +35% melee damage / -4 effective Max HP cap",
      "• Vampiric Fang: Eliminating any Rift mob heals +3 HP (capped)",
      "• Executioner's Mark: +50% execute damage at <=35% HP"
  )}
)
foreach ($gItem in $relicGroups) {
  $gb = New-Object System.Drawing.SolidBrush $gItem.Color
  $sg.DrawString($gItem.Tree, $fS_Bold, $gb, 90, $gItem.Y)
  $gb.Dispose()
  for ($j = 0; $j -lt $gItem.Items.Count; $j++) {
    $sg.DrawString($gItem.Items[$j], $fS_Body, $sbM, 94, ($gItem.Y + 32 + $j * 36))
  }
}

# Panel 3: Bottom-Center Boss FSM & Co-op (710, 410, 560, 595)
Draw-Panel $sg 710 410 560 595 "3. VOID WARDEN FSM & CO-OP MECHANICS" (New-Color 255 168 85 247)
$bossLines = @(
  @{ H = "Cinematic Boss Intro (CameraJuice)"; B = "2.2s eased minecraft:free pan + title + impact shake presets"; Br = $sbC },
  @{ H = "Party-Scaled 2-Phase FSM (BossController)"; B = "180 / 250 / 320 / 390 HP • Synced rd:boss_phase & rd:boss_state"; Br = $sbW },
  @{ H = "Telegraphed Attacks (TelegraphSystem)"; B = "Void Slam (3.8b Circle) • Rift Charge (Lane) • Void Nova (Ring)"; Br = $sbA },
  @{ H = "Phase 2 Weak-Point Barrier (<=50% HP)"; B = "Spawns 2 rd:void_crystal nodes granting 70% DR -> 3s Stagger"; Br = $sbR },
  @{ H = "Co-op Downed & Sneak-to-Revive"; B = "20s bleedout • Hold Sneak (2.8b, 2.5s) -> 50% HP + 3s i-frames"; Br = $sbG }
)
for ($i = 0; $i -lt $bossLines.Count; $i++) {
  $ly = 475 + $i * 102
  $sg.DrawString($bossLines[$i].H, $fS_Bold, $bossLines[$i].Br, 736, $ly)
  $sg.DrawString($bossLines[$i].B, $fS_Body, $sbM, 736, ($ly + 30))
}

# Panel 4: Bottom-Right Engineering & QA (1296, 410, 560, 595)
Draw-Panel $sg 1296 410 560 595 "4. MARKETPLACE ENGINEERING & QA" (New-Color 255 110 231 183)
$engLines = @(
  @{ H = "Strict TypeScript + Modern Script API 2.x"; B = "system.beforeEvents.startup • Custom Components V2 (1.21.90)"; Br = $sbG },
  @{ H = "Non-Destructive Compatibility"; B = "Zero player.json override • Drop-in Survival safe alongside packs"; Br = $sbW },
  @{ H = "Crash, Disconnect & /reload Recovery"; B = "rd:in_rift, rd:return_pos & rd:active_arena DynamicProperties"; Br = $sbC },
  @{ H = "Edge-Case Hardening (v1.0.0)"; B = "Overworld-only guard • Loot overflow drop • Arena place/break lock"; Br = $sbA },
  @{ H = "Automated Marketplace QA Suite (npm run qa)"; B = "319/319 checks passed: manifests, UV bounds, sounds, .mcaddon"; Br = $sbG }
)
for ($i = 0; $i -lt $engLines.Count; $i++) {
  $ly = 475 + $i * 102
  $sg.DrawString($engLines[$i].H, $fS_Bold, $engLines[$i].Br, 1322, $ly)
  $sg.DrawString($engLines[$i].B, $fS_Body, $sbM, 1322, ($ly + 30))
}

$sg.DrawString("PORTFOLIO SHOWCASE  •  DIST/RIFTDELVERS.MCADDON  •  READY FOR BUCKET OF CRABS", $fS_H2, $sbC, 960, 1026, $sfCenterS)

$sbW.Dispose(); $sbC.Dispose(); $sbM.Dispose(); $sbG.Dispose(); $sbR.Dispose(); $sbA.Dispose()
$fS_H1.Dispose(); $fS_H2.Dispose(); $fS_Pan.Dispose(); $fS_Body.Dispose(); $fS_Bold.Dispose(); $sfCenterS.Dispose()
$sg.Dispose()
$ctxS.Bitmap.Save((Join-Path $PortfolioDir "showcase_systems_1920x1080.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$ctxS.Bitmap.Dispose()

Write-Host "[compose] Successfully generated all 4 portfolio PNGs in portfolio/"
