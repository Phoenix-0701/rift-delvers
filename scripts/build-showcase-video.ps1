param(
  [Parameter(Mandatory = $true)][string]$FfmpegPath,
  [Parameter(Mandatory = $true)][string]$HeaderKeyArt,
  [Parameter(Mandatory = $true)][string]$ThumbEmblem
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$Root = Split-Path -Parent $PSScriptRoot
$TmpDir = Join-Path $Root "portfolio\video_tmp"
$OutMp4 = Join-Path $Root "portfolio\RiftDelvers_Showcase.mp4"
$WavPath = Join-Path $TmpDir "soundtrack.wav"

$csharp = @"
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;

public static class RiftVideoRenderer {
    private const int W = 1920;
    private const int H = 1080;
    private const int TOTAL_FRAMES = 1200;

    private static float Clamp01(float v) {
        if (v < 0f) return 0f;
        if (v > 1f) return 1f;
        return v;
    }

    private static float SmoothStep(float a, float b, float x) {
        float t = Clamp01((x - a) / (b - a));
        return t * t * (3f - 2f * t);
    }

    private static GraphicsPath RoundedRect(float x, float y, float w, float h, float r) {
        GraphicsPath p = new GraphicsPath();
        float d = r * 2f;
        p.AddArc(x, y, d, d, 180, 90);
        p.AddArc(x + w - d, y, d, d, 270, 90);
        p.AddArc(x + w - d, y + h - d, d, d, 0, 90);
        p.AddArc(x, y + h - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }

    private static void DrawBackdrop(Graphics g, Brush bgBrush, Pen gridPen, Brush accentBrush, int frame) {
        g.FillRectangle(bgBrush, 0, 0, W, H);
        int offset = (frame * 1) % 48;
        for (int gx = offset; gx < W; gx += 48) g.DrawLine(gridPen, gx, 0, gx, H);
        for (int gy = offset; gy < H; gy += 48) g.DrawLine(gridPen, 0, gy, W, gy);
        g.FillRectangle(accentBrush, 0, 0, W, 5);
    }

    private static void DrawParticles(Graphics g, int frame, int count) {
        for (int i = 0; i < count; i++) {
            float seed = i * 137.5f;
            float px = ((seed * 19.3f + frame * (0.4f + (i % 5) * 0.15f)) % W);
            float py = H - ((seed * 11.7f + frame * (1.2f + (i % 4) * 0.35f)) % H);
            int alpha = 55 + (int)(Math.Sin(frame * 0.08 + i) * 40 + 40);
            Color c = (i % 2 == 0) ? Color.FromArgb(alpha, 110, 240, 255) : Color.FromArgb(alpha, 192, 110, 255);
            using (SolidBrush b = new SolidBrush(c)) {
                int sz = 4 + (i % 3) * 2;
                g.FillEllipse(b, px, py, sz, sz);
            }
        }
    }

    private static void DrawPill(Graphics g, string text, float x, float y, Font f, Color borderCol, Color textCol) {
        SizeF sz = g.MeasureString(text, f);
        float pw = sz.Width + 26f;
        float ph = 36f;
        using (GraphicsPath p = RoundedRect(x, y, pw, ph, 8f))
        using (SolidBrush fill = new SolidBrush(Color.FromArgb(205, 16, 14, 30)))
        using (Pen pen = new Pen(borderCol, 1.8f))
        using (SolidBrush tb = new SolidBrush(textCol)) {
            g.FillPath(fill, p);
            g.DrawPath(pen, p);
            g.DrawString(text, f, tb, x + 13f, y + 7f);
        }
    }

    private static void DrawContain(Graphics g, Image img, float x, float y, float w, float h) {
        float sc = Math.Min(w / img.Width, h / img.Height);
        float dw = img.Width * sc;
        float dh = img.Height * sc;
        g.DrawImage(img, x + (w - dw) * 0.5f, y + (h - dh) * 0.5f, dw, dh);
    }

    public static void Render(string ffmpegExe, string tmpDir, string headerArtPath, string thumbPath, string wavPath, string outMp4Path) {
        Image headerArt = Image.FromFile(headerArtPath);
        Image thumbImg = Image.FromFile(thumbPath);

        string[] prefixes = new string[] { "warden_p1", "warden_p2", "stalker", "sentinel", "crystal" };
        Image[][] turntables = new Image[5][];
        for (int m = 0; m < 5; m++) {
            turntables[m] = new Image[48];
            for (int a = 0; a < 48; a++) {
                string fp = Path.Combine(tmpDir, prefixes[m] + "_" + a.ToString("D2") + ".png");
                turntables[m][a] = Image.FromFile(fp);
            }
        }

        // Shared Fonts & Brushes
        Font fHero = new Font("Segoe UI", 80f, FontStyle.Bold);
        Font fH1 = new Font("Segoe UI", 34f, FontStyle.Bold);
        Font fH2 = new Font("Segoe UI", 16f, FontStyle.Bold);
        Font fPan = new Font("Segoe UI", 18f, FontStyle.Bold);
        Font fCard = new Font("Segoe UI", 15f, FontStyle.Bold);
        Font fBody = new Font("Segoe UI", 13f, FontStyle.Regular);
        Font fSmall = new Font("Segoe UI", 11.5f, FontStyle.Bold);

        StringFormat sfCenter = new StringFormat();
        sfCenter.Alignment = StringAlignment.Center;

        Brush bgBrush = new LinearGradientBrush(new Point(0, 0), new Point(W, H), Color.FromArgb(255, 10, 8, 22), Color.FromArgb(255, 22, 15, 42));
        Pen gridPen = new Pen(Color.FromArgb(20, 140, 115, 230), 1f);
        Brush accentBrush = new LinearGradientBrush(new Point(0, 0), new Point(W, 0), Color.FromArgb(255, 90, 235, 255), Color.FromArgb(255, 180, 85, 255));

        Brush bWhite = new SolidBrush(Color.FromArgb(255, 248, 248, 255));
        Brush bShadow = new SolidBrush(Color.FromArgb(215, 0, 0, 0));
        Brush bCyan = new SolidBrush(Color.FromArgb(255, 110, 240, 255));
        Brush bPurple = new SolidBrush(Color.FromArgb(255, 192, 132, 252));
        Brush bMuted = new SolidBrush(Color.FromArgb(255, 200, 198, 228));
        Brush bGreen = new SolidBrush(Color.FromArgb(255, 110, 231, 183));
        Brush bGold = new SolidBrush(Color.FromArgb(255, 251, 191, 36));
        Brush bRed = new SolidBrush(Color.FromArgb(255, 251, 113, 133));

        Bitmap frameBmp = new Bitmap(W, H, PixelFormat.Format32bppArgb);
        Graphics g = Graphics.FromImage(frameBmp);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

        byte[] rawBuffer = new byte[W * H * 4];
        Rectangle fullRect = new Rectangle(0, 0, W, H);

        ProcessStartInfo psi = new ProcessStartInfo();
        psi.FileName = ffmpegExe;
        psi.Arguments = "-y -f rawvideo -vcodec rawvideo -pix_fmt bgra -s 1920x1080 -r 30 -i - -i \"" + wavPath + "\" -c:v libx264 -pix_fmt yuv420p -preset medium -crf 18 -c:a aac -b:a 192k -movflags +faststart -shortest \"" + outMp4Path + "\"";
        psi.UseShellExecute = false;
        psi.RedirectStandardInput = true;
        psi.RedirectStandardError = true;
        psi.CreateNoWindow = true;

        Process proc = Process.Start(psi);
        Stream stdin = proc.StandardInput.BaseStream;
        string stderrLog = "";
        System.Threading.Tasks.Task errTask = System.Threading.Tasks.Task.Run(() => {
            stderrLog = proc.StandardError.ReadToEnd();
        });

        try {
            for (int f = 0; f < TOTAL_FRAMES; f++) {
                if (f < 180) {
                    // SCENE 1 (0:00-0:06): Hero Reveal with Ken Burns zoom
                    float t = f / 180f;
                    float zoom = 1.0f + t * 0.08f;
                    float sw = headerArt.Width / zoom;
                    float sh = headerArt.Height / zoom;
                    float sx = (headerArt.Width - sw) * (0.35f + 0.35f * t);
                    float sy = (headerArt.Height - sh) * 0.45f;
                    g.DrawImage(headerArt, new RectangleF(0, 0, W, H), new RectangleF(sx, sy, sw, sh), GraphicsUnit.Pixel);

                    using (LinearGradientBrush leftScrim = new LinearGradientBrush(new Point(0, 0), new Point(1250, 0), Color.FromArgb(230, 8, 6, 18), Color.FromArgb(0, 8, 6, 18))) {
                        leftScrim.WrapMode = WrapMode.TileFlipXY;
                        g.FillRectangle(leftScrim, 0, 0, 1246, H);
                    }
                    DrawParticles(g, f, 28);

                    float slide = SmoothStep(0.05f, 0.28f, t);
                    float tx = 92f - (1f - slide) * 60f;
                    DrawPill(g, "MINECRAFT BEDROCK 1.21.120+  •  v1.0.0", tx, 620f, fSmall, Color.FromArgb(255, 110, 240, 255), Color.FromArgb(255, 190, 248, 255));
                    g.DrawString("RIFT DELVERS", fHero, bShadow, tx + 4f, 674f);
                    g.DrawString("RIFT DELVERS", fHero, bWhite, tx, 670f);
                    g.DrawString("CO-OP ROGUELITE DUNGEON & EXTRACTION ADD-ON", fH1, bCyan, tx + 4f, 792f);
                    g.DrawString("Vertical-Slice Asset, Systems & 2-Phase Boss FSM Showcase", fPan, bMuted, tx + 6f, 858f);
                    DrawPill(g, "SCRIPT API 2.12.0  •  CUSTOM COMPONENTS V2  •  1-4 PLAYERS", tx + 4f, 922f, fSmall, Color.FromArgb(255, 168, 85, 247), Color.FromArgb(255, 235, 215, 255));
                }
                else if (f < 390) {
                    // SCENE 2 (0:06-0:13): Animated Core Extraction Loop + Shard Gamble
                    int lf = f - 180;
                    float t = lf / 210f;
                    DrawBackdrop(g, bgBrush, gridPen, accentBrush, f);
                    DrawParticles(g, f, 18);

                    g.DrawString("CORE 5-8 MINUTE EXTRACTION LOOP", fH1, bWhite, 72f, 44f);
                    g.DrawString("Drop-in Survival compatible  •  Overworld instancing above Rift Anchor", fH2, bCyan, 74f, 108f);

                    string[] titles = new string[] { "RIFT ANCHOR", "ROOM 1: WAVE", "RELIC PEDESTAL", "ROOM 2: CONDUITS", "ROOM 3: SURGE", "EXTRACTION SHRINE" };
                    string[] subs = new string[] { "Overworld Sky Arena\nY=290 (1-4 Players)", "Vanguard Wave\n+8 Shards", "Draft 1 of 3 Relics\n45s Intermission", "Shatter 3 Crystals\nVoid Collapse (+11)", "Elites + 3x3 Magma\n+14 Shards", "1x Safe (33 Shards)\nOR 3x Boss Gamble" };
                    Color[] cols = new Color[] { Color.FromArgb(255, 110, 240, 255), Color.FromArgb(255, 168, 85, 247), Color.FromArgb(255, 56, 189, 248), Color.FromArgb(255, 217, 70, 239), Color.FromArgb(255, 251, 113, 133), Color.FromArgb(255, 251, 191, 36) };

                    int activeIdx = Math.Min(5, (int)(t * 7.2f));
                    float nw = 266f, nh = 210f, gap = 34f, x0 = 78f, y0 = 220f;
                    for (int i = 0; i < 6; i++) {
                        float nx = x0 + i * (nw + gap);
                        bool lit = i <= activeIdx;
                        bool cur = i == activeIdx;
                        float pop = cur ? (float)Math.Sin(lf * 0.25) * 6f : 0f;
                        using (GraphicsPath p = RoundedRect(nx, y0 - pop, nw, nh, 14f))
                        using (SolidBrush fill = new SolidBrush(Color.FromArgb(lit ? 235 : 140, lit ? 28 : 16, lit ? 22 : 14, lit ? 54 : 30)))
                        using (Pen pen = new Pen(lit ? cols[i] : Color.FromArgb(90, 100, 100, 130), cur ? 3.5f : 2f))
                        using (SolidBrush tb = new SolidBrush(lit ? cols[i] : Color.FromArgb(140, 140, 140, 170))) {
                            g.FillPath(fill, p);
                            g.DrawPath(pen, p);
                            g.DrawString(titles[i], fCard, tb, nx + nw * 0.5f, y0 - pop + 34f, sfCenter);
                            g.DrawString(subs[i], fBody, lit ? bWhite : bMuted, nx + nw * 0.5f, y0 - pop + 96f, sfCenter);
                        }
                        if (i < 5) {
                            using (Pen ap = new Pen(lit ? Color.FromArgb(230, 130, 235, 255) : Color.FromArgb(70, 90, 90, 120), 3.5f)) {
                                ap.EndCap = LineCap.ArrowAnchor;
                                g.DrawLine(ap, nx + nw + 4f, y0 + nh * 0.5f, nx + nw + gap - 4f, y0 + nh * 0.5f);
                            }
                        }
                    }

                    // Bottom Risk vs Reward Loot Calculator Panel
                    using (GraphicsPath lp = RoundedRect(78f, 510f, 1764f, 450f, 16f))
                    using (SolidBrush lfill = new SolidBrush(Color.FromArgb(225, 18, 15, 35)))
                    using (Pen lpen = new Pen(Color.FromArgb(255, 251, 191, 36), 2f)) {
                        g.FillPath(lfill, lp);
                        g.DrawPath(lpen, lp);
                    }
                    int shards = (int)Math.Round(33f * Clamp01(t / 0.55f));
                    bool bossGamble = t > 0.62f;
                    int shownShards = bossGamble ? 99 : shards;
                    int dia = Math.Max(1, shownShards / 6);
                    int ame = Math.Max(2, shownShards / 2);
                    int eme = Math.Max(1, shownShards / 4);
                    if (shownShards == 0) { dia = 0; ame = 0; eme = 0; }

                    g.DrawString("RISK vs. REWARD EXTRACTION PAYOUT", fPan, bGold, 118f, 544f);
                    g.DrawString("UNEXTRACTED POOL: " + shownShards + " RIFT SHARDS  " + (bossGamble ? "[BOSS VICTORY 3x MULTIPLIER]" : "[SAFE EXTRACTION 1x]"), fH1, bossGamble ? bGold : bCyan, 118f, 608f);

                    // Progress bar
                    using (GraphicsPath bp = RoundedRect(118f, 688f, 1684f, 40f, 10f))
                    using (SolidBrush bbg = new SolidBrush(Color.FromArgb(255, 30, 26, 52))) {
                        g.FillPath(bbg, bp);
                    }
                    float barFrac = Clamp01(shownShards / 99f);
                    if (barFrac > 0.01f) {
                        using (GraphicsPath fp = RoundedRect(118f, 688f, Math.Max(24f, 1684f * barFrac), 40f, 10f))
                        using (Brush fbr = new LinearGradientBrush(new Point(118, 688), new Point(1802, 688), Color.FromArgb(255, 56, 189, 248), Color.FromArgb(255, 251, 191, 36))) {
                            g.FillPath(fbr, fp);
                        }
                    }

                    g.DrawString("REWARD PAYOUT:   " + dia + " Diamonds   •   " + ame + " Amethyst Shards   •   " + eme + " Emeralds", fPan, bWhite, 118f, 772f);
                    g.DrawString("Party Wipe Penalty: 0x Loot (All unextracted shards lost)  •  Overflow items drop safely at Overworld return point", fBody, bMuted, 118f, 834f);
                }
                else if (f < 630) {
                    // SCENE 3 (0:13-0:21): Live 360° 3D Turntable of REAL .geo.json Models
                    int lf = f - 390;
                    float t = lf / 240f;
                    DrawBackdrop(g, bgBrush, gridPen, accentBrush, f);
                    DrawParticles(g, f, 22);

                    int angleIdx = (lf / 2) % 48;
                    bool phase2 = lf >= 120; // switch at 0:17!

                    g.DrawString("REAL-TIME 3D ENTITY TURNTABLE (PACKS/RP/MODELS/ENTITY/*.GEO.JSON)", fH1, bWhite, 72f, 44f);
                    g.DrawString("100% software-rendered from the actual Bedrock geometries & UV-mapped PNG textures", fH2, bCyan, 74f, 108f);

                    // Center Void Warden Card
                    Color wardenBorder = phase2 ? Color.FromArgb(255, 244, 63, 94) : Color.FromArgb(255, 168, 85, 247);
                    using (GraphicsPath cp = RoundedRect(690f, 175f, 540f, 780f, 18f))
                    using (SolidBrush cf = new SolidBrush(Color.FromArgb(230, 22, 16, 44)))
                    using (Pen cpen = new Pen(wardenBorder, 3f)) {
                        g.FillPath(cf, cp);
                        g.DrawPath(cpen, cp);
                    }
                    Image wardenImg = turntables[phase2 ? 1 : 0][angleIdx];
                    DrawContain(g, wardenImg, 720f, 200f, 480f, 560f);
                    g.DrawString(phase2 ? "VOID WARDEN — PHASE 2 (ENRAGED)" : "VOID WARDEN — PHASE 1", fPan, phase2 ? bRed : bPurple, 960f, 790f, sfCenter);
                    g.DrawString("180 / 250 / 320 / 390 Party-Scaled HP\nSynced rd:boss_phase • rd:boss_state • rd:shielded", fBody, bMuted, 960f, 838f, sfCenter);

                    // Left Card: Rift Stalker
                    using (GraphicsPath lp = RoundedRect(80f, 235f, 540f, 660f, 16f))
                    using (SolidBrush lfBrush = new SolidBrush(Color.FromArgb(220, 18, 15, 36)))
                    using (Pen lpen = new Pen(Color.FromArgb(255, 56, 189, 248), 2f)) {
                        g.FillPath(lfBrush, lp);
                        g.DrawPath(lpen, lp);
                    }
                    DrawContain(g, turntables[2][angleIdx], 150f, 265f, 400f, 450f);
                    g.DrawString("rd:rift_stalker", fPan, bCyan, 350f, 745f, sfCenter);
                    g.DrawString("24 HP • Speed 0.34 • Fast Shadow Assassin", fBody, bMuted, 350f, 790f, sfCenter);

                    // Right Card: Rift Sentinel & Void Crystal alternating/side-by-side
                    using (GraphicsPath rp = RoundedRect(1300f, 235f, 540f, 660f, 16f))
                    using (SolidBrush rfBrush = new SolidBrush(Color.FromArgb(220, 18, 15, 36)))
                    using (Pen rpen = new Pen(Color.FromArgb(255, 217, 70, 239), 2f)) {
                        g.FillPath(rfBrush, rp);
                        g.DrawPath(rpen, rp);
                    }
                    DrawContain(g, turntables[3][angleIdx], 1315f, 275f, 250f, 380f);
                    DrawContain(g, turntables[4][(angleIdx * 2) % 48], 1575f, 295f, 250f, 340f);
                    g.DrawString("rd:rift_sentinel  &  rd:void_crystal", fPan, bPurple, 1570f, 745f, sfCenter);
                    g.DrawString("36 HP Armored Construct  •  25 HP Weak-Point Shield", fBody, bMuted, 1570f, 790f, sfCenter);

                    // Phase 2 violet flash right around transition (lf = 120..136)
                    if (lf >= 120 && lf <= 136) {
                        int fa = (int)(160 * (1f - (lf - 120) / 16f));
                        using (SolidBrush fb = new SolidBrush(Color.FromArgb(fa, 180, 40, 255))) {
                            g.FillRectangle(fb, 0, 0, W, H);
                        }
                    }
                }
                else if (f < 840) {
                    // SCENE 4 (0:21-0:28): 9-Relic Synergy Matrix & Co-op Sneak-Revive
                    int lf = f - 630;
                    float t = lf / 210f;
                    DrawBackdrop(g, bgBrush, gridPen, accentBrush, f);

                    g.DrawString("9-RELIC SYNERGY MATRIX & CO-OP SNEAK-TO-REVIVE", fH1, bWhite, 72f, 44f);
                    g.DrawString("Event-driven combat hooks with exact % scaling, tick cooldowns & re-entrancy guards", fH2, bCyan, 74f, 108f);

                    int activeCol = Math.Min(2, (int)(t * 3.2f));
                    string[] colTitles = new string[] { "STORM SYNERGY", "FROST SYNERGY", "BERSERK SYNERGY" };
                    Color[] colColors = new Color[] { Color.FromArgb(255, 56, 189, 248), Color.FromArgb(255, 103, 232, 249), Color.FromArgb(255, 251, 113, 133) };
                    string[][] colItems = new string[][] {
                        new string[] { "Chain Spark\nEvery 3rd hit arcs 50% dmg (min 4) to 2 foes", "Static Rush\nSpeed II (3s) on Spark or 5th hit (6s CD)", "Storm Siphon\nKilling Shocked foe restores +4 HP" },
                        new string[] { "Rime Edge\nHits apply Slowness II (2.5s) & tag Chilled", "Shatter Core\n+40% dmg to Chilled + 3.5b AoE (2s CD)", "Glacial Ward\n<=50% HP triggers 5b Slow III (15s CD)" },
                        new string[] { "Blood Pact\n+35% melee dmg / -4 effective Max HP cap", "Vampiric Fang\nEliminating any Rift mob restores +3 HP", "Executioner's Mark\n+50% execute damage at <=35% HP" }
                    };

                    for (int c = 0; c < 3; c++) {
                        float cx = 72f + c * 604f;
                        bool hl = c == activeCol;
                        using (GraphicsPath cp = RoundedRect(cx, 175f, 572f, 530f, 16f))
                        using (SolidBrush cf = new SolidBrush(Color.FromArgb(hl ? 240 : 190, hl ? 26 : 16, hl ? 22 : 14, hl ? 50 : 32)))
                        using (Pen cpen = new Pen(colColors[c], hl ? 3.5f : 1.5f))
                        using (SolidBrush tb = new SolidBrush(colColors[c])) {
                            g.FillPath(cf, cp);
                            g.DrawPath(cpen, cp);
                            g.DrawString(colTitles[c], fPan, tb, cx + 28f, 206f);
                        }
                        for (int r = 0; r < 3; r++) {
                            float ry = 274f + r * 136f;
                            using (GraphicsPath rp = RoundedRect(cx + 24f, ry, 524f, 114f, 10f))
                            using (SolidBrush rf = new SolidBrush(Color.FromArgb(220, 14, 12, 28))) {
                                g.FillPath(rf, rp);
                            }
                            g.DrawString(colItems[c][r], fBody, bWhite, cx + 42f, ry + 20f);
                        }
                    }

                    // Bottom Simulated Bedrock ActionBar: Co-op Sneak-to-Revive
                    using (GraphicsPath rp = RoundedRect(72f, 745f, 1776f, 240f, 16f))
                    using (SolidBrush rf = new SolidBrush(Color.FromArgb(230, 18, 15, 35)))
                    using (Pen rpen = new Pen(Color.FromArgb(255, 110, 231, 183), 2f)) {
                        g.FillPath(rf, rp);
                        g.DrawPath(rpen, rp);
                    }
                    g.DrawString("CO-OP DOWNED & SNEAK-TO-REVIVE TELEMETRY (5-TICK LOOP)", fPan, bGreen, 108f, 774f);
                    float revPct = Clamp01((t - 0.12f) / 0.72f);
                    int filled = (int)Math.Round(revPct * 10);
                    string barStr = "[";
                    for (int k = 0; k < 10; k++) barStr += (k < filled) ? "#" : "-";
                    barStr += "] " + ((int)Math.Round(revPct * 100)) + "%";
                    string hudText = (revPct >= 0.99f)
                        ? "[Revived] Teammate recovered at 50% HP + 3s Grace Invulnerability!"
                        : "Reviving Teammate (Hold Sneak within 2.8b • 2.5s):  " + barStr;

                    using (GraphicsPath hp = RoundedRect(108f, 842f, 1704f, 70f, 10f))
                    using (SolidBrush hf = new SolidBrush(Color.FromArgb(240, 10, 10, 16))) {
                        g.FillPath(hf, hp);
                    }
                    g.DrawString(hudText, fPan, (revPct >= 0.99f) ? bGreen : bGold, 960f, 860f, sfCenter);
                    g.DrawString("Near-death <= 4 HP locks movement (20s bleedout) instead of instant wipe  •  Room clear auto-revives downed allies", fBody, bMuted, 108f, 932f);
                }
                else if (f < 1050) {
                    // SCENE 5 (0:28-0:35): Live Top-Down Void Warden 2-Phase FSM Simulation
                    int lf = f - 840;
                    float t = lf / 210f;
                    DrawBackdrop(g, bgBrush, gridPen, accentBrush, f);

                    g.DrawString("VOID WARDEN 2-PHASE FSM — TELEGRAPHS & WEAK-POINT BARRIER", fH1, bWhite, 72f, 44f);
                    g.DrawString("Room 4 Throne Arena (19x19)  •  TelegraphSystem + BossController + CameraJuice", fH2, bCyan, 74f, 108f);

                    // Arena Box (centered)
                    float ax = 580f, ay = 200f, asz = 760f;
                    using (GraphicsPath ap = RoundedRect(ax, ay, asz, asz, 14f))
                    using (SolidBrush af = new SolidBrush(Color.FromArgb(240, 18, 15, 34)))
                    using (Pen apen = new Pen(Color.FromArgb(255, 139, 92, 246), 3f)) {
                        g.FillPath(af, ap);
                        g.DrawPath(apen, ap);
                    }

                    // 4 Pillars + Center beacon
                    float unit = asz / 19f;
                    int[] pxOff = new int[] { 5, 13, 5, 13 };
                    int[] pzOff = new int[] { 5, 5, 13, 13 };
                    for (int p = 0; p < 4; p++) {
                        using (SolidBrush pb = new SolidBrush(Color.FromArgb(255, 76, 29, 149))) {
                            g.FillRectangle(pb, ax + pxOff[p] * unit, ay + pzOff[p] * unit, unit, unit);
                        }
                    }
                    using (SolidBrush cb = new SolidBrush(Color.FromArgb(140, 56, 189, 248))) {
                        g.FillRectangle(cb, ax + 8 * unit, ay + 8 * unit, 3 * unit, 3 * unit);
                    }

                    // Simulation timeline:
                    // 0.00-0.30: Void Slam (circle 3.8b), Boss HP 100% -> 50%
                    // 0.30-0.72: Phase 2 Barrier (2 crystals alive, 70% DR), Void Nova ring (3.2-8.5b)
                    // 0.72-1.00: Crystals broken -> STAGGERED -> Boss HP 50% -> 0% VICTORY
                    float bossX = ax + 9.5f * unit;
                    float bossY = ay + 7.5f * unit;
                    float bossHp = (t < 0.30f) ? (1f - 0.5f * (t / 0.30f)) : (t < 0.72f ? 0.5f - 0.06f * ((t - 0.30f) / 0.42f) : Math.Max(0f, 0.44f * (1f - (t - 0.72f) / 0.22f)));
                    bool p2 = t >= 0.30f;
                    bool shielded = (t >= 0.30f && t < 0.72f);
                    bool staggered = (t >= 0.72f && t < 0.88f);

                    // Telegraphs (kept cleanly inside arena bounds)
                    if (t < 0.26f) {
                        float r = 3.8f * unit * Clamp01(t / 0.22f);
                        using (SolidBrush tf = new SolidBrush(Color.FromArgb(95, 244, 63, 94)))
                        using (Pen tp = new Pen(Color.FromArgb(240, 251, 113, 133), 3f)) {
                            g.FillEllipse(tf, bossX - r, bossY - r, r * 2f, r * 2f);
                            g.DrawEllipse(tp, bossX - r, bossY - r, r * 2f, r * 2f);
                        }
                        g.DrawString("VOID SLAM TELEGRAPH (3.8b Circle)", fSmall, bRed, bossX, bossY - r - 28f, sfCenter);
                    } else if (t >= 0.35f && t < 0.68f) {
                        float rOut = 7.2f * unit;
                        float rIn = 2.9f * unit;
                        using (Pen tpOut = new Pen(Color.FromArgb(230, 217, 70, 239), 4f))
                        using (Pen tpIn = new Pen(Color.FromArgb(230, 110, 240, 255), 3f)) {
                            g.DrawEllipse(tpOut, bossX - rOut, bossY - rOut, rOut * 2f, rOut * 2f);
                            g.DrawEllipse(tpIn, bossX - rIn, bossY - rIn, rIn * 2f, rIn * 2f);
                        }
                        g.DrawString("PHASE 2: VOID NOVA RING (3.2-8.5b)", fSmall, bPurple, bossX, bossY + rOut + 10f, sfCenter);
                    }

                    // Weak-Point Crystals + Tethers
                    if (shielded) {
                        float c1x = ax + 3.5f * unit, c1y = ay + 9.5f * unit;
                        float c2x = ax + 15.5f * unit, c2y = ay + 9.5f * unit;
                        using (Pen tether = new Pen(Color.FromArgb(210, 232, 121, 249), 3f)) {
                            tether.DashStyle = DashStyle.Dash;
                            g.DrawLine(tether, c1x, c1y, bossX, bossY);
                            g.DrawLine(tether, c2x, c2y, bossX, bossY);
                        }
                        using (SolidBrush cb2 = new SolidBrush(Color.FromArgb(255, 232, 121, 249))) {
                            g.FillEllipse(cb2, c1x - 16f, c1y - 16f, 32f, 32f);
                            g.FillEllipse(cb2, c2x - 16f, c2y - 16f, 32f, 32f);
                        }
                        g.DrawString("Weak-Point", fSmall, bWhite, c1x, c1y + 22f, sfCenter);
                        g.DrawString("Weak-Point", fSmall, bWhite, c2x, c2y + 22f, sfCenter);
                    }

                    // Boss Marker
                    Color bossCol = staggered ? Color.FromArgb(255, 251, 191, 36) : (p2 ? Color.FromArgb(255, 244, 63, 94) : Color.FromArgb(255, 168, 85, 247));
                    using (SolidBrush bb = new SolidBrush(bossCol)) {
                        g.FillEllipse(bb, bossX - 24f, bossY - 24f, 48f, 48f);
                    }
                    g.DrawString("BOSS", fSmall, bWhite, bossX, bossY - 10f, sfCenter);

                    // Players dodging
                    float p1x = ax + (7.5f + (float)Math.Sin(t * 14f) * 2.5f) * unit;
                    float p1y = ay + (11.5f - (p2 ? 2.8f : 0f)) * unit;
                    float p2x = ax + (12.0f + (float)Math.Cos(t * 12f) * 2.0f) * unit;
                    float p2y = ay + (12.0f - (p2 ? 2.5f : 0f)) * unit;
                    using (SolidBrush plb = new SolidBrush(Color.FromArgb(255, 56, 189, 248))) {
                        g.FillEllipse(plb, p1x - 13f, p1y - 13f, 26f, 26f);
                        g.FillEllipse(plb, p2x - 13f, p2y - 13f, 26f, 26f);
                    }

                    // Top Boss Bar & Status
                    string bossStateStr = (bossHp <= 0.01f) ? "VICTORY! 3x LOOT CLAIMED" : (staggered ? "SHIELD BROKEN — STAGGERED (3s)!" : (shielded ? "PHASE 2: VOID BARRIER ACTIVE (-70% DMG)" : "PHASE 1: CHASE / SLAM / CHARGE"));
                    using (GraphicsPath hpBg = RoundedRect(580f, 152f, 760f, 28f, 8f))
                    using (SolidBrush hfb = new SolidBrush(Color.FromArgb(240, 28, 20, 46))) {
                        g.FillPath(hfb, hpBg);
                    }
                    if (bossHp > 0.01f) {
                        using (GraphicsPath hpFill = RoundedRect(580f, 152f, Math.Max(20f, 760f * bossHp), 28f, 8f))
                        using (SolidBrush hff = new SolidBrush(bossCol)) {
                            g.FillPath(hff, hpFill);
                        }
                    }
                    g.DrawString(bossStateStr, fCard, (bossHp <= 0.01f) ? bGreen : (staggered ? bGold : bWhite), 960f, 976f, sfCenter);
                }
                else {
                    // SCENE 6 (0:35-0:40): Marketplace QA & Release End Card
                    int lf = f - 1050;
                    float t = lf / 150f;
                    DrawBackdrop(g, bgBrush, gridPen, accentBrush, f);
                    DrawParticles(g, f, 26);

                    DrawContain(g, thumbImg, 160f, 260f, 520f, 520f);
                    g.DrawString("RIFT DELVERS  v1.0.0", fHero, bWhite, 760f, 225f);
                    g.DrawString("READY FOR MINECRAFT MARKETPLACE PARTNER STUDIOS", fPan, bCyan, 768f, 368f);

                    string[] checks = new string[] {
                        "[PASS]  Strict TypeScript + @minecraft/server 2.12.0 & server-ui 2.4.0",
                        "[PASS]  Custom Components V2 (1.21.90)  •  Zero player.json Override",
                        "[PASS]  Crash, Disconnect, /reload & Full-Inventory Overflow Recovery",
                        "[PASS]  319 / 319 Automated Marketplace QA Checks + Packaged .mcaddon"
                    };
                    for (int i = 0; i < 4; i++) {
                        if (t >= i * 0.14f) {
                            g.DrawString(checks[i], fPan, bGreen, 768f, 462f + i * 74f);
                        }
                    }
                    g.DrawString("50/50 Gameplay Engineering & Game Design Portfolio Vertical Slice", fH2, bMuted, 768f, 800f);

                    // Clean outro fade to dark over last 0.7s
                    if (t > 0.82f) {
                        int fa = (int)(255 * Clamp01((t - 0.82f) / 0.18f));
                        using (SolidBrush fb = new SolidBrush(Color.FromArgb(fa, 6, 5, 14))) {
                            g.FillRectangle(fb, 0, 0, W, H);
                        }
                    }
                }

                BitmapData bd = frameBmp.LockBits(fullRect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
                Marshal.Copy(bd.Scan0, rawBuffer, 0, rawBuffer.Length);
                frameBmp.UnlockBits(bd);
                stdin.Write(rawBuffer, 0, rawBuffer.Length);
            }
        } finally {
            stdin.Flush();
            stdin.Close();
            proc.WaitForExit();
            errTask.Wait();
            g.Dispose();
            frameBmp.Dispose();
            headerArt.Dispose();
            thumbImg.Dispose();
            for (int m = 0; m < 5; m++) {
                for (int a = 0; a < 48; a++) turntables[m][a].Dispose();
            }
            bgBrush.Dispose(); gridPen.Dispose(); accentBrush.Dispose();
            bWhite.Dispose(); bShadow.Dispose(); bCyan.Dispose(); bPurple.Dispose();
            bMuted.Dispose(); bGreen.Dispose(); bGold.Dispose(); bRed.Dispose();
            fHero.Dispose(); fH1.Dispose(); fH2.Dispose(); fPan.Dispose(); fCard.Dispose(); fBody.Dispose(); fSmall.Dispose();
            sfCenter.Dispose();
        }

        if (proc.ExitCode != 0) {
            throw new Exception("ffmpeg failed with exit code " + proc.ExitCode + ": " + stderrLog);
        }
    }
}
"@

Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Drawing
[RiftVideoRenderer]::Render($FfmpegPath, $TmpDir, $HeaderKeyArt, $ThumbEmblem, $WavPath, $OutMp4)
Write-Host "[video] Encoded $OutMp4"
