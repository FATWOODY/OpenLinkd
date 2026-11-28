# Generates the OPENLINKD brand assets (original work; Barlow Condensed is SIL OFL).
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from PIL import Image, ImageDraw, ImageFont
import io, os, math

FONT = "/usr/share/fonts/truetype/sand-box/google/Barlow Condensed/BarlowCondensed-ExtraBold.ttf"
OUT = "/workspace/openlinkd/theme/build/assets"
BLUE = "#f2b632"; WHITE = "#ffffff"; DARK = "#06191a"  # BLUE is the accent: gold

font = TTFont(FONT); gs = font.getGlyphSet(); cmap = font.getBestCmap(); upm = font["head"].unitsPerEm

def text_paths(text, scale, tracking, x0=0, baseline=0):
    """Return list of (char, path_d, x_start, x_end) with y flipped, glyph outlines."""
    x = x0; out = []
    for ch in text:
        g = gs[cmap[ord(ch)]]
        pen = SVGPathPen(gs)
        tp = TransformPen(pen, (scale, 0, 0, -scale, x, baseline))
        g.draw(tp)
        bp = BoundsPen(gs); g.draw(bp)
        out.append((ch, pen.getCommands(), x, x + g.width*scale))
        x += g.width*scale + tracking
    return out, x - tracking

def fmt(d): return d
def logo_svg(w, h, pad_x, pad_y, text="OPENLINKD", split=4, colors=(WHITE, BLUE), tracking_em=0.06):
    # fit text into (w - 2pad_x) x (h - 2pad_y) using cap height
    capH = font["OS/2"].sCapHeight
    scale_h = (h - 2*pad_y) / capH
    tr = tracking_em*upm
    _, total_u = text_paths(text, 1.0, tr)
    scale_w = (w - 2*pad_x) / (total_u)
    scale = min(scale_h, scale_w)
    tr_s = tr*scale
    _, total = text_paths(text, scale, tr_s)
    x0 = (w - total)/2; baseline = h/2 + capH*scale/2
    paths, _ = text_paths(text, scale, tr_s, x0, baseline)
    a = " ".join(p for c,p,_,_ in paths[:split]); b = " ".join(p for c,p,_,_ in paths[split:])
    return a, b

def write(name, s): open(os.path.join(OUT,name),"w").write(s)

# 1) wide logo (transparent), white + blue
W,H = 1364, 259
a,b = logo_svg(W,H,10,28)
wide = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" role="img" aria-label="OPENLINKD"><title>OPENLINKD</title><path fill="{WHITE}" d="{a}"/><path fill="{BLUE}" d="{b}"/></svg>\n'
write("OpenlinkdLogo.svg", wide)
# dark variant (for light backgrounds)
write("OpenlinkdLogoDark.svg", wide.replace(WHITE, DARK))

# 2) favicon / mark: "OL" on rounded dark tile
S=64
a,b = logo_svg(S,S,9,18,text="OL",split=1,tracking_em=0.02)
fav = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {S} {S}"><title>OPENLINKD</title><rect width="{S}" height="{S}" rx="14" fill="{DARK}"/><path fill="{WHITE}" d="{a}"/><path fill="{BLUE}" d="{b}"/></svg>\n'
write("OpenlinkdFavicon.svg", fav)

# PNG rendering via PIL (re-rasterise glyphs with PIL using same font)
def pil_font(size): 
    f = ImageFont.truetype(FONT, size); return f
def draw_text_fit(img, box, text, split, colors, tracking_em=0.06):
    # draw text centred in box with width/height fit; returns nothing
    x0,y0,x1,y1 = box; bw=x1-x0; bh=y1-y0
    # find font size so cap height fits and width fits
    size = 10
    for s in range(10, 1200):
        f = pil_font(s)
        capH = f.getbbox("H")[3]-f.getbbox("H")[1]
        widths = [f.getlength(c) for c in text]
        tw = sum(widths) + tracking_em*s*(len(text)-1)
        if capH > bh or tw > bw: break
        size = s
    f = pil_font(size); capH = f.getbbox("H")[3]-f.getbbox("H")[1]
    widths = [f.getlength(c) for c in text]
    tw = sum(widths) + tracking_em*size*(len(text)-1)
    d = ImageDraw.Draw(img)
    x = x0 + (bw - tw)/2
    top = f.getbbox("H")[1]
    y = y0 + (bh - capH)/2 - top
    for i,c in enumerate(text):
        d.text((x,y), c, font=f, fill=colors[0] if i<split else colors[1])
        x += widths[i] + tracking_em*size

def png(name, size, draw):
    im = Image.new("RGBA", size, (0,0,0,0)); draw(im); im.save(os.path.join(OUT,name))

W1,H1 = 1310,298
png("OpenlinkdLogo.png",(W1,H1), lambda im: draw_text_fit(im,(10,30,W1-10,H1-30),"OPENLINKD",4,(WHITE,BLUE)))
W2,H2 = 517,298
png("OpenlinkdMark.png",(W2,H2), lambda im: draw_text_fit(im,(40,50,W2-40,H2-50),"OL",1,(WHITE,BLUE),0.02))

# icons 512
def icon(name, rounded):
    im = Image.new("RGBA",(512,512),(0,0,0,0))
    d = ImageDraw.Draw(im)
    if rounded: d.rounded_rectangle((0,0,511,511), radius=110, fill=DARK)
    else: d.rectangle((0,0,511,511), fill=DARK)
    # safe zone for maskable: text within central 60%
    draw_text_fit(im,(84,150,428,362),"OL",1,(WHITE,BLUE),0.02)
    if not rounded: im = im.convert("RGB")
    im.save(os.path.join(OUT,name))
icon("openlinkd512_maskable.png", False)
icon("openlinkd512_rounded.png", True)

# key art 1200x675 (og:image)
ka = Image.new("RGB",(1200,675),DARK)
d = ImageDraw.Draw(ka)
for y in range(675):  # vertical gradient
    t=y/675; c=(int(4+6*t), int(25+30*t), int(27+32*t)); d.line([(0,y),(1200,y)], fill=c)
tmp = Image.new("RGBA",(1200,675),(0,0,0,0))
draw_text_fit(tmp,(100,230,1100,430),"OPENLINKD",4,(WHITE,BLUE))
ka.paste(tmp,(0,0),tmp)
sub = ImageFont.truetype(FONT, 44)
tag = "MULTIPLAYER WORLD STRATEGY"
tw = sub.getlength(tag)
d.text(((1200-tw)/2, 470), tag, font=sub, fill="#8fc9bd")
ka.save(os.path.join(OUT,"OpenlinkdKeyArt.jpg"), quality=88)
print(os.listdir(OUT))
