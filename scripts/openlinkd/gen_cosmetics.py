#!/usr/bin/env python3
"""Generate the OPENLINKD starter cosmetics catalog and its images.

Inputs (downloaded, see ASSET_CREDITS.md):
  SRC/gi/icons/ffffff/transparent/1x1/<author>/<icon>.svg   game-icons.net (CC BY 3.0 / CC0)
  SRC/acg/<Id>_1K-JPG_Color.jpg                             ambientCG (CC0)
Outputs: OUT/{crowns,flags,skins}/*, OUT/cosmetics.json
Patterns and effects are original, generated here.
"""
import base64, io, json, math, os, sys
import cairosvg
from PIL import Image, ImageDraw, ImageFilter, ImageOps

SRC = sys.argv[1]
OUT = sys.argv[2]
URL = "/openlinkd-cosmetics"
GI = os.path.join(SRC, "gi/icons/ffffff/transparent/1x1")
for d in ("crowns", "flags", "skins"):
    os.makedirs(os.path.join(OUT, d), exist_ok=True)

credits = []  # (file, title, author, source, license)

def icon(author, name, px):
    path = os.path.join(GI, author, name + ".svg")
    png = cairosvg.svg2png(url=path, output_width=px, output_height=px)
    return Image.open(io.BytesIO(png)).convert("RGBA")

GI_AUTHOR = {"lorc": "Lorc", "delapouite": "Delapouite", "skoll": "Skoll", "sbed": "Sbed"}
def gi_credit(file, author, name):
    credits.append((file, name, GI_AUTHOR.get(author, author),
                    f"https://game-icons.net/1x1/{author}/{name}.html",
                    "CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/)"))

# ---------------------------------------------------------------- palettes
PALETTES = {
    "ol_ember": ("#2b0f0e", "#ff7a1a"), "ol_glacier": ("#0e2a3b", "#9be7ff"),
    "ol_verdant": ("#123d1f", "#7ee081"), "ol_royal": ("#2a1650", "#f2c94c"),
    "ol_neon": ("#0b0b1e", "#ff2bd6"), "ol_toxic": ("#1a1f0a", "#c6ff00"),
    "ol_steel": ("#3a4250", "#c9d1dc"), "ol_sunset": ("#5b1a3c", "#ffb347"),
    "ol_ocean": ("#04364a", "#3fc1c9"), "ol_blood": ("#140404", "#c1121f"),
    "ol_ivory": ("#f4efe1", "#3b3024"), "ol_mint": ("#e8fff4", "#1b9e77"),
    "ol_cyber": ("#00121f", "#00f0ff"), "ol_desert": ("#c2a878", "#6b4f2a"),
    "ol_midnight": ("#05070f", "#4b6cb7"), "ol_sakura": ("#fff0f5", "#e75480"),
}

# ---------------------------------------------------------------- patterns
def encode(bits, w, h, scale):
    assert 2 <= w <= 129 and 2 <= h <= 65 and 0 <= scale <= 7
    b1 = (scale & 7) | (((w - 2) & 0x1F) << 3)
    b2 = (((w - 2) >> 5) & 0x03) | (((h - 2) & 0x3F) << 2)
    data = bytearray([0, b1, b2]) + bytearray((w * h + 7) // 8)
    for y in range(h):
        for x in range(w):
            if bits(x, y):  # set bit = secondary colour
                i = y * w + x
                data[3 + (i >> 3)] |= 1 << (i & 7)
    s = base64.urlsafe_b64encode(bytes(data)).decode().rstrip("=")
    assert len(s) <= 1403, len(s)
    return s

def icon_bits(author, name, tile, inner):
    im = icon(author, name, inner).split()[3]
    canvas = Image.new("L", (tile, tile), 0)
    o = (tile - inner) // 2
    canvas.paste(im, (o, o))
    px = canvas.load()
    return lambda x, y: px[x, y] > 110

GEOM = {
    "pinstripe": (16, 16, 1, lambda x, y: x % 8 < 2),
    "checkerboard": (16, 16, 2, lambda x, y: (x // 8 + y // 8) % 2 == 0),
    "diagonal_bands": (32, 32, 1, lambda x, y: (x + y) % 16 < 6),
    "chevron_march": (32, 16, 1, lambda x, y: (abs((x % 32) - 16) + y) % 16 < 5),
    "polka": (24, 24, 1, lambda x, y: (x - 12) ** 2 + (y - 12) ** 2 < 30),
    "honeycomb": (30, 26, 1, lambda x, y: min(abs(((x + (15 if (y // 13) % 2 else 0)) % 30) - 15),
                                              abs((y % 13) - 6.5) * 2) < 2),
    "argyle": (32, 32, 1, lambda x, y: abs(x - 16) + abs(y - 16) < 13),
    "crosshatch": (16, 16, 1, lambda x, y: x % 8 == 0 or y % 8 == 0),
    "waves": (64, 16, 1, lambda x, y: abs(y - 8 - 5 * math.sin(x / 64 * 2 * math.pi * 2)) < 2.2),
    "brickwork": (32, 16, 1, lambda x, y: y % 8 == 0 or ((x + (16 if (y // 8) % 2 else 0)) % 32) == 0),
    "circuit": (64, 64, 1, lambda x, y: (x % 16 == 0 and (y // 16) % 2 == 0) or (y % 16 == 8 and (x // 16) % 3 != 1)
                or ((x % 16 - 0) ** 2 + (y % 16 - 8) ** 2 < 6)),
    "scales": (24, 12, 1, lambda x, y: abs(math.hypot((x % 24) - 12, y - 12) - 10) < 1.6
               or abs(math.hypot((x % 24) - (0 if x % 24 < 12 else 24), y) - 10) < 1.6),
    "starfield": (64, 64, 0, lambda x, y: ((x * 73856093) ^ (y * 19349663)) % 97 == 0),
    "tartan": (48, 48, 1, lambda x, y: (x % 24 < 4) ^ (y % 24 < 4) or (x % 12 == 6) or (y % 12 == 6)),
    "spiral_galaxy": (64, 64, 1, lambda x, y: (math.atan2(y - 32, x - 32) * 3 + math.hypot(x - 32, y - 32) / 4) % (2 * math.pi) < 2.2),
    "zigzag": (32, 16, 1, lambda x, y: abs(((x % 16) - 8)) == (y % 8) or abs(((x % 16) - 8)) == (y % 8) + 1),
}
ICON_PATTERNS = {  # name -> (author, icon)
    "skull_legion": ("lorc", "skull-crossed-bones"), "dragon_banner": ("lorc", "dragon-head"),
    "wolf_pack": ("lorc", "wolf-head"), "lion_pride": ("lorc", "lion"),
    "eagle_crest": ("lorc", "eagle-emblem"), "atomic_age": ("skoll", "atom"),
    "hazard_zone": ("lorc", "radioactive"), "anchor_fleet": ("lorc", "anchor"),
    "rocket_corps": ("lorc", "rocket"), "trident_tide": ("lorc", "trident"),
    "fortress": ("lorc", "castle"), "star_swirl": ("lorc", "star-swirl"),
}

RAR_PRICE = {"common": 100, "uncommon": 200, "rare": 400, "epic": 1000}
FLAG_PRICE = {"common": 110, "uncommon": 230, "rare": 440, "epic": 1100}
CROWN_PRICE = {"common": 100, "uncommon": 250, "rare": 480, "epic": 1100}
EFFECT_PRICE = {"common": 75, "uncommon": 200, "rare": 400}

def base(name, rarity, price, artist="OPENLINKD"):
    d = {"name": name, "affiliateCode": None, "product": None, "artist": artist, "rarity": rarity}
    if price is not None:
        d["priceHard"] = price
        d["priceSoft"] = price * 45  # same 45 Caps : 1 Pu ratio as upstream's catalogue
    return d

pal_names = list(PALETTES)
patterns = {}
geom_rarity = ["common"] * 8 + ["uncommon"] * 5 + ["rare"] * 3
for i, (name, (w, h, s, f)) in enumerate(GEOM.items()):
    r = geom_rarity[i]
    pals = [pal_names[(i * 3 + k) % len(pal_names)] for k in range(3)]
    p = base(name, r, RAR_PRICE[r])
    p["pattern"] = encode(f, w, h, s)
    p["colorPalettes"] = [{"name": n, "isArchived": False} for n in pals]
    patterns[name] = p
icon_rarity = ["uncommon"] * 4 + ["rare"] * 5 + ["epic"] * 3
for i, (name, (a, ic)) in enumerate(ICON_PATTERNS.items()):
    r = icon_rarity[i]
    pals = [pal_names[(i * 5 + k) % len(pal_names)] for k in range(2)]
    p = base(name, r, RAR_PRICE[r], artist=f"OPENLINKD (icon by {GI_AUTHOR[a]}, game-icons.net)")
    p["pattern"] = encode(icon_bits(a, ic, 48, 34), 48, 48, 1)
    p["colorPalettes"] = [{"name": n, "isArchived": False} for n in pals]
    patterns[name] = p
    gi_credit(f"pattern:{name}", a, ic)
# supporter-exclusive (not for sale: no price)
patterns["supporter_sigil"] = {**base("supporter_sigil", "legendary", None),
    "pattern": encode(icon_bits("lorc", "laurel-crown", 48, 36), 48, 48, 1),
    "colorPalettes": [{"name": "ol_royal", "isArchived": False}, {"name": "ol_neon", "isArchived": False}]}
gi_credit("pattern:supporter_sigil", "lorc", "laurel-crown")

# ---------------------------------------------------------------- crowns
def metal(img, top, bottom):
    a = img.split()[3]
    w, h = img.size
    grad = Image.new("RGBA", (w, h))
    dr = ImageDraw.Draw(grad)
    for y in range(h):
        t = y / (h - 1)
        c = tuple(int(top[k] * (1 - t) + bottom[k] * t) for k in range(3))
        dr.line([(0, y), (w, y)], fill=c + (255,))
    grad.putalpha(a)
    shadow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shadow.putalpha(a.filter(ImageFilter.GaussianBlur(4)).point(lambda v: int(v * 0.6)))
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.alpha_composite(shadow, (2, 3))
    out.alpha_composite(grad)
    return out

METALS = {"gold": ((255, 236, 140), (184, 120, 20)), "silver": ((245, 248, 255), (130, 140, 160)),
          "ruby": ((255, 120, 130), (140, 10, 30)), "emerald": ((150, 255, 180), (10, 110, 60)),
          "obsidian": ((120, 110, 150), (20, 15, 35)), "plasma": ((140, 250, 255), (120, 40, 220))}
CROWNS = [  # name, author, icon, metal, rarity
    ("golden_crown", "lorc", "crown", "gold", "common"),
    ("silver_crown", "lorc", "crown", "silver", "common"),
    ("ruby_crown", "lorc", "crown", "ruby", "uncommon"),
    ("laurel_wreath", "lorc", "laurel-crown", "gold", "uncommon"),
    ("emerald_tiara", "lorc", "queen-crown", "emerald", "uncommon"),
    ("crowned_skull", "lorc", "crowned-skull", "obsidian", "rare"),
    ("queens_plasma", "lorc", "queen-crown", "plasma", "rare"),
    ("chalice_of_kings", "lorc", "jeweled-chalice", "gold", "epic"),
]
crowns = {}
for name, a, ic, m, r in CROWNS:
    img = metal(icon(a, ic, 240), *METALS[m])
    c = Image.new("RGBA", (256, 256), (0, 0, 0, 0)); c.alpha_composite(img, (8, 6))
    fn = f"crowns/{name}.png"; c.save(os.path.join(OUT, fn), optimize=True)
    crowns[name] = {**base(name, r, CROWN_PRICE[r], artist=f"OPENLINKD (icon by {GI_AUTHOR[a]})"), "url": f"{URL}/{fn}"}
    gi_credit(fn, a, ic)

# ---------------------------------------------------------------- flags (3:2 emblem banners)
def hexrgb(h): return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
FLAGS = [  # name, author, icon, layout, bg1, bg2, fg, rarity
    ("iron_wolf", "lorc", "wolf-head", "solid", "#20262e", None, "#d8dee9", "common"),
    ("red_dragon", "lorc", "dragon-head", "hband", "#7a0c12", "#111111", "#f2c94c", "common"),
    ("sea_lords", "lorc", "anchor", "vband", "#0b3d91", "#ffffff", "#0b3d91", "common"),
    ("star_league", "lorc", "star-swirl", "diag", "#2a1650", "#f2c94c", "#ffffff", "common"),
    ("pride_of_lions", "lorc", "lion", "hband", "#e0a100", "#7a3e00", "#2b1600", "uncommon"),
    ("atomic_union", "skoll", "atom", "solid", "#04364a", None, "#3fc1c9", "uncommon"),
    ("hazard_republic", "lorc", "radioactive", "diag", "#111111", "#f6d300", "#f6d300", "uncommon"),
    ("trident_dominion", "lorc", "trident", "vband", "#003049", "#00a6a6", "#fefae0", "uncommon"),
    ("eagle_empire", "lorc", "eagle-emblem", "hband", "#1b1b1b", "#c1121f", "#f2c94c", "rare"),
    ("rocket_federation", "lorc", "rocket", "diag", "#0b0b1e", "#ff2bd6", "#00f0ff", "rare"),
    ("bone_brotherhood", "lorc", "skull-crossed-bones", "solid", "#0a0a0a", None, "#f4efe1", "rare"),
    ("castle_crown", "lorc", "castle", "hband", "#5b1a3c", "#2a1650", "#f2c94c", "epic"),
]
flags = {}
W, H = 384, 256
for name, a, ic, lay, b1, b2, fg, r in FLAGS:
    im = Image.new("RGBA", (W, H), hexrgb(b1) + (255,))
    dr = ImageDraw.Draw(im)
    if lay == "hband": dr.rectangle([0, H // 3, W, 2 * H // 3], fill=hexrgb(b2))
    if lay == "vband": dr.rectangle([0, 0, W // 3, H], fill=hexrgb(b2))
    if lay == "diag": dr.polygon([(0, H), (W, 0), (W, H)], fill=hexrgb(b2))
    emb = icon(a, ic, 180)
    col = Image.new("RGBA", emb.size, hexrgb(fg) + (255,)); col.putalpha(emb.split()[3])
    halo = Image.new("RGBA", emb.size, (0, 0, 0, 0)); halo.putalpha(emb.split()[3].filter(ImageFilter.MaxFilter(9)).point(lambda v: int(v * 0.55)))
    im.alpha_composite(halo, ((W - 180) // 2, (H - 180) // 2)); im.alpha_composite(col, ((W - 180) // 2, (H - 180) // 2))
    fn = f"flags/{name}.png"; im.convert("RGB").save(os.path.join(OUT, fn), optimize=True)
    flags[name] = {**base(name, r, FLAG_PRICE[r], artist=f"OPENLINKD (emblem by {GI_AUTHOR[a]})"), "url": f"{URL}/{fn}"}
    gi_credit(fn, a, ic)

# ---------------------------------------------------------------- skins (CC0 ambientCG, radial-faded 1024 tiles)
SKINS = [("molten_core", "Lava004", "epic"), ("frozen_realm", "Ice002", "rare"),
         ("marble_palace", "Marble006", "rare"), ("gilded_plate", "Metal034", "uncommon"),
         ("overgrowth", "Moss002", "uncommon"), ("badlands", "Ground054", "common")]
SKIN_PRICE = {"common": 100, "uncommon": 200, "rare": 480, "epic": 1100}
skins = {}
for name, aid, r in SKINS:
    src = Image.open(os.path.join(SRC, "acg", f"{aid}_1K-JPG_Color.jpg")).convert("RGB").resize((1024, 1024))
    mask = Image.new("L", (1024, 1024), 0)
    ImageDraw.Draw(mask).ellipse([40, 40, 984, 984], fill=255)
    src.putalpha(mask.filter(ImageFilter.GaussianBlur(40)))
    fn = f"skins/{name}.webp"; src.save(os.path.join(OUT, fn), quality=80, method=6)
    skins[name] = {**base(name, r, SKIN_PRICE[r], artist="OPENLINKD (texture: ambientCG)"), "url": f"{URL}/{fn}"}
    credits.append((fn, aid, "ambientCG (Lennart Demes)", f"https://ambientcg.com/view?id={aid}", "CC0 1.0"))

# ---------------------------------------------------------------- effects (original params; defaults from AGPL EffectEditorState)
def eff(name, et, r, attrs):
    return {**base(name, r, EFFECT_PRICE[r]), "effectType": et, "attributes": attrs}
def grad(c, size=4, speed=10): return {"type": "gradient", "colors": c, "colorSize": size, "movementSpeed": speed}
def trans(c, f=1): return {"type": "transition", "colors": c, "frequency": f}
def spiral(c, rad=6, st=3, rot=4): return {"type": "spiral", "colors": c, "radius": rad, "strands": st, "rotationSpeed": rot}
def boom(kind, nuke, c, mult=1.0, dens=300):
    d = {"type": kind, "nukeType": nuke, "colors": c, "size": round(210 * mult), "speed": 140, "thickness": 4, "transitionSpeed": 1}
    if kind != "shockwave": d["density"] = dens
    return d
EMBER = ["#ff7a1a", "#ffd166", "#ef233c"]; ICE = ["#9be7ff", "#ffffff", "#4ea8de"]
NEON = ["#ff2bd6", "#00f0ff", "#7b2cff"]; TOXIC = ["#c6ff00", "#39ff14", "#0b3d0b"]
GOLD = ["#f2c94c", "#fff3b0", "#b8860b"]; RAINBOW = ["#ff0000", "#ff9900", "#ffee00", "#33dd33", "#3399ff", "#9933ff"]
E = {}
def add(e): E.setdefault(e["effectType"], {})[e["name"]] = e
add(eff("ember_wake", "transportShipTrail", "common", grad(EMBER)))
add(eff("frost_wake", "transportShipTrail", "common", grad(ICE)))
add(eff("neon_wake", "transportShipTrail", "uncommon", trans(NEON, 2)))
add(eff("rainbow_wake", "transportShipTrail", "rare", grad(RAINBOW, 3, 14)))
add(eff("ember_contrail", "nukeTrail", "common", grad(EMBER)))
add(eff("toxic_contrail", "nukeTrail", "common", grad(TOXIC)))
add(eff("gilded_helix", "nukeTrail", "uncommon", spiral(GOLD)))
add(eff("neon_vortex", "nukeTrail", "rare", spiral(NEON, 7, 4, 5)))
add(eff("frost_ring", "nukeExplosion", "common", boom("shockwave", "atom", ICE)))
add(eff("ember_burst", "nukeExplosion", "uncommon", boom("embers", "atom", EMBER)))
add(eff("toxic_bloom", "nukeExplosion", "uncommon", boom("sparkles", "hydro", TOXIC, 1.6, 450)))
add(eff("neon_supernova", "nukeExplosion", "rare", boom("sparkles", "hydro", NEON, 1.6, 500)))
add(eff("gold_rain", "nukeExplosion", "rare", boom("sparkles", "mirvWarhead", GOLD, 0.5, 120)))
add(eff("gilded_structures", "structures", "uncommon", grad(GOLD)))
add(eff("neon_structures", "structures", "rare", trans(NEON, 1)))
add(eff("frost_fleet", "warship", "common", grad(ICE)))
add(eff("ember_fleet", "warship", "uncommon", trans(EMBER, 1)))
add(eff("gold_express", "train", "common", grad(GOLD)))
add(eff("neon_rails", "railroad", "uncommon", grad(NEON, 6, 8)))

# ---------------------------------------------------------------- bundles (~30% under sum of items)
def bundle(name, disp, desc, rar, items):
    total = 0
    for t, n, *pal in items:
        if t == "pattern": total += patterns[n]["priceHard"]
        elif t == "flag": total += flags[n]["priceHard"]
        elif t == "crown": total += crowns[n]["priceHard"]
        elif t == "skin": total += skins[n]["priceHard"]
        elif t == "effect": total += next(g[n] for g in E.values() if n in g)["priceHard"]
    price = int(round(total * 0.7 / 10) * 10)
    out = []
    for t, n, *pal in items:
        it = {"type": t, "name": n}
        if pal:
            it["colorPalette"] = pal[0]
            # A pack must grant a palette the pattern actually offers, or the
            # client has no tile for the flare and the buyer can never equip it.
            if t == "pattern" and not any(x["name"] == pal[0] for x in patterns[n]["colorPalettes"]):
                patterns[n]["colorPalettes"].append({"name": pal[0], "isArchived": False})
        out.append(it)
    return name, {"name": name, "displayName": disp, "description": desc, "priceHard": price, "rarity": rar, "items": out}, total
packs = {}
for n, p, tot in [
    bundle("ember_lord", "Ember Lord", "Fire-themed pattern, crown and effects", "rare",
           [("pattern", "dragon_banner", "ol_ember"), ("crown", "ruby_crown"), ("effect", "ember_wake"), ("effect", "ember_contrail"), ("effect", "ember_burst"), ("effect", "ember_fleet")]),
    bundle("ice_age", "Ice Age", "Frozen skin, flag and effects", "rare",
           [("skin", "frozen_realm"), ("flag", "iron_wolf"), ("effect", "frost_wake"), ("effect", "frost_ring"), ("effect", "frost_fleet")]),
    bundle("neon_nights", "Neon Nights", "Neon pattern and the full neon effect set", "epic",
           [("pattern", "circuit", "ol_neon"), ("flag", "rocket_federation"), ("effect", "neon_wake"), ("effect", "neon_vortex"), ("effect", "neon_supernova"), ("effect", "neon_structures"), ("effect", "neon_rails")]),
    bundle("golden_empire", "Golden Empire", "Gold crown, flag and gilded effects", "epic",
           [("crown", "golden_crown"), ("flag", "castle_crown"), ("pattern", "fortress", "ol_royal"), ("effect", "gilded_helix"), ("effect", "gilded_structures"), ("effect", "gold_rain"), ("effect", "gold_express")]),
    bundle("starter_kit", "Starter Kit", "Three commons to get you started", "common",
           [("pattern", "pinstripe", pal_names[0]), ("flag", "sea_lords"), ("crown", "silver_crown")]),
]:
    packs[n] = p
    print(f"bundle {n}: {p['priceHard']} Pu (items sum {tot})")

catalog = {
    "colorPalettes": {k: {"name": k, "primaryColor": a, "secondaryColor": b} for k, (a, b) in PALETTES.items()},
    "patterns": patterns, "flags": flags, "crowns": crowns, "skins": skins, "effects": E,
    "currencyPacks": {
        n: {"name": n, "displayName": d, "currency": "hard", "amount": a, "bonusAmount": b, "affiliateCode": None,
            "product": {"productId": n, "priceId": n, "price": f"${usd}"}, "rarity": r}
        for n, d, a, b, usd, r in [
            ("spark", "Spark", 100, 0, "4.99", "common"), ("charge", "Charge", 250, 50, "9.99", "uncommon"),
            ("surge", "Surge", 600, 200, "19.99", "rare"), ("overload", "Overload", 1500, 500, "49.99", "epic"),
            ("singularity", "Singularity", 3500, 1500, "99.99", "legendary")]},
    "packs": packs,
    "subscriptions": {},
    "promotions": [],    # OPENLINKD classes sold in the shop (rare tier, 45 Caps per Plutonium).
    # Numbers live in packages/engine-api/src/game/PlayerClasses.ts.
    "classes": {
        n: {"name": n, "displayName": d, "description": desc, "rarity": "rare", "priceHard": 400, "priceSoft": 18000}
        for n, d, desc in [
            ("admiral", "Admiral", "Twice the landing boats, 50% faster boats, cheap tough warships; weaker on land."),
            ("aviator", "Aviator", "Airlift troops anywhere, Aegis SAMs, Stealth atom bombs; 15% smaller army.")]},
}
with open(os.path.join(OUT, "cosmetics.json"), "w") as f:
    json.dump(catalog, f, indent=1)

# credits
lines = ["# OPENLINKD cosmetics: asset credits", "",
         "Generated by `scripts/openlinkd/gen_cosmetics.py`. Patterns, palettes, effects and layouts are original",
         "OPENLINKD work licensed CC BY-SA 4.0 (same as `resources/`). Third-party art below keeps its own licence;",
         "derived images (recoloured crowns, emblem flags, faded skins) are released CC BY-SA 4.0 where the source allows.", "",
         "Icons made by Lorc, Skoll and others from game-icons.net, licensed CC BY 3.0.",
         "Textures from ambientCG.com, licensed CC0 1.0.", "",
         "| Used as | Source asset | Author | Source URL | Licence |", "|---|---|---|---|---|"]
for fn, t, a, u, l in credits:
    lines.append(f"| {fn} | {t} | {a} | {u} | {l} |")
credits = "\n".join(lines) + "\n"
# Repo-root ASSET_CREDITS.md, plus a public copy served at
# /openlinkd-cosmetics/CREDITS.txt (the site build only serves known types).
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "ASSET_CREDITS.md"), "w").write(credits)
open(os.path.join(OUT, "CREDITS.txt"), "w").write(credits)
n_eff = sum(len(g) for g in E.values())
print(f"patterns={len(patterns)} flags={len(flags)} crowns={len(crowns)} skins={len(skins)} effects={n_eff} packs={len(packs)} credits={len(credits)}")
