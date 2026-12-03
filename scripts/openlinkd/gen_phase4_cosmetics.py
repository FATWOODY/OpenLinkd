#!/usr/bin/env python3
"""OPENLINKD phase 4: add map skins, territory patterns and nuke explosions
to resources/public/openlinkd-cosmetics/cosmetics.json.

Additive and idempotent: existing entries are left as they are, these are
(re)written by name. Everything here is original OPENLINKD work made in code
(colors and bit patterns); no third-party art is used.
Usage: python3 scripts/openlinkd/gen_phase4_cosmetics.py
"""
import base64, json, math, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
CATALOG = os.path.join(ROOT, "resources/public/openlinkd-cosmetics/cosmetics.json")

# Same price tables as gen_cosmetics.py (Caps price = 45 x Plutonium).
RAR_PRICE = {"common": 100, "uncommon": 200, "rare": 400, "epic": 1000}
EFFECT_PRICE = {"common": 75, "uncommon": 200, "rare": 400}


def base(name, rarity, price):
    return {"name": name, "affiliateCode": None, "product": None, "artist": "OPENLINKD",
            "rarity": rarity, "priceHard": price, "priceSoft": price * 45}


def encode(bits, w, h, scale):  # identical to gen_cosmetics.py
    assert 2 <= w <= 129 and 2 <= h <= 65 and 0 <= scale <= 7
    b1 = (scale & 7) | (((w - 2) & 0x1F) << 3)
    b2 = (((w - 2) >> 5) & 0x03) | (((h - 2) & 0x3F) << 2)
    data = bytearray([0, b1, b2]) + bytearray((w * h + 7) // 8)
    for y in range(h):
        for x in range(w):
            if bits(x, y):
                i = y * w + x
                data[3 + (i >> 3)] |= 1 << (i & 7)
    s = base64.urlsafe_b64encode(bytes(data)).decode().rstrip("=")
    assert len(s) <= 1403, len(s)
    return s


# ---------------------------------------------------------------- map skins
# (name, rarity, ocean, sand, plains, highland, mountain)
MAP_SKINS = [
    ("polar_map", "uncommon", "#2f5f7f", "#d6e2e8", "#eef3f6", "#c3d0d8", "#ffffff"),
    ("dune_sea_map", "uncommon", "#2e6c8c", "#ecd39c", "#dcb878", "#bf8f58", "#8c5c3a"),
    ("tropic_map", "uncommon", "#1d9fb3", "#f2e0a6", "#5cc26a", "#3a9a50", "#d6e6cf"),
    ("autumn_map", "rare", "#3d6b86", "#d9c38f", "#c98a3c", "#a3592b", "#ece3d2"),
    ("parchment_map", "rare", "#a7b6a3", "#e8d8ae", "#dcc794", "#c6aa78", "#9a7c55"),
    ("ashfall_map", "epic", "#1c2830", "#5b4b43", "#433d3a", "#6e3b28", "#b0411f"),
    ("midnight_map", "epic", "#0b1230", "#2c3160", "#1f3c5c", "#3b2c6c", "#b3abff"),
]

# ---------------------------------------------------------------- patterns
PATTERNS = {
    # name: (rarity, w, h, scale, bits, palettes)
    "herringbone": ("common", 16, 16, 1,
                    lambda x, y: ((x + y) % 8 < 3) if (x // 8) % 2 == 0 else ((x - y) % 8 < 3),
                    ["ol_desert", "ol_steel", "ol_ivory"]),
    "basketweave": ("common", 16, 16, 1,
                    lambda x, y: (y % 8 in (1, 2, 5, 6)) if ((x // 8 + y // 8) % 2 == 0) else (x % 8 in (1, 2, 5, 6)),
                    ["ol_sunset", "ol_mint", "ol_midnight"]),
    "triangles": ("common", 16, 16, 1,
                  lambda x, y: abs((x % 16) - 8) <= (y % 16) / 2 - 0.5,
                  ["ol_ember", "ol_ocean", "ol_cyber"]),
    "lattice": ("uncommon", 24, 24, 1,
                lambda x, y: abs(((x + y) % 24) - 12) < 1.5 or abs(((x - y) % 24) - 12) < 1.5,
                ["ol_royal", "ol_glacier", "ol_blood"]),
    "ripples": ("uncommon", 32, 32, 1,
                lambda x, y: int(math.hypot(x - 16, y - 16)) % 6 < 2,
                ["ol_ocean", "ol_sakura", "ol_toxic"]),
    "crescents": ("uncommon", 24, 24, 1,
                  lambda x, y: math.hypot(x - 12, y - 12) < 8 and math.hypot(x - 15, y - 10) >= 7,
                  ["ol_midnight", "ol_royal", "ol_ivory"]),
    "sunburst": ("rare", 64, 64, 1,
                 lambda x, y: (math.atan2(y - 32, x - 32) * 16 / math.pi) % 2 < 1 or math.hypot(x - 32, y - 32) < 5,
                 ["ol_sunset", "ol_royal", "ol_ember"]),
    "labyrinth": ("rare", 32, 32, 1,
                  lambda x, y: (x % 8 == 0 and ((x // 8 * 7 + y // 8 * 3) % 3 != 0))
                  or (y % 8 == 0 and ((x // 8 * 5 + y // 8 * 11) % 3 != 1)),
                  ["ol_neon", "ol_verdant", "ol_cyber"]),
}

# ---------------------------------------------------------------- nuke explosions
SIZES = {"atom": 210, "hydro": 336, "mirvWarhead": 105}
DENSITY = {"atom": 300, "hydro": 480, "mirvWarhead": 140}
EXPLOSIONS = [
    # name, rarity, visual type, nukeType, colors
    ("plasma_ring", "common", "shockwave", "atom", ["#7b2cff", "#ff2bd6", "#ffffff"]),
    ("solar_flare", "rare", "sparkles", "atom", ["#fff3b0", "#ffb347", "#ff7a1a"]),
    ("abyss_ring", "uncommon", "shockwave", "hydro", ["#04364a", "#3fc1c9", "#e8fff4"]),
    ("crimson_embers", "rare", "embers", "hydro", ["#c1121f", "#ff7a1a", "#140404"]),
    ("frost_shards", "uncommon", "sparkles", "mirvWarhead", ["#9be7ff", "#ffffff", "#4b6cb7"]),
    ("toxic_embers", "uncommon", "embers", "mirvWarhead", ["#c6ff00", "#39ff14", "#1a1f0a"]),
]


def main():
    with open(CATALOG) as f:
        c = json.load(f)
    pal_known = set(c["colorPalettes"])
    added = []

    eff = c.setdefault("effects", {})
    skins = eff.setdefault("mapSkin", {})
    for name, r, ocean, sand, plains, high, mount in MAP_SKINS:
        e = base(name, r, RAR_PRICE[r])
        e["effectType"] = "mapSkin"
        e["attributes"] = {"type": "palette", "oceanColor": ocean, "sandColor": sand,
                           "plainsColor": plains, "highlandColor": high, "mountainColor": mount}
        skins[name] = e
        added.append(("map skin", name, r, e["priceHard"]))

    for name, (r, w, h, sc, f, pals) in PATTERNS.items():
        assert name not in c["patterns"] or c["patterns"][name]["artist"] == "OPENLINKD"
        assert all(p in pal_known for p in pals)
        p = base(name, r, RAR_PRICE[r])
        p["pattern"] = encode(f, w, h, sc)
        p["colorPalettes"] = [{"name": n, "isArchived": False} for n in pals]
        c["patterns"][name] = p
        added.append(("pattern", name, r, p["priceHard"]))

    nx = eff.setdefault("nukeExplosion", {})
    for name, r, vt, nt, colors in EXPLOSIONS:
        assert name not in nx or nx[name]["artist"] == "OPENLINKD"
        a = {"type": vt, "nukeType": nt, "colors": colors, "size": SIZES[nt], "speed": 140,
             "thickness": 4, "transitionSpeed": 1}
        if vt != "shockwave":
            a["density"] = DENSITY[nt]
        e = base(name, r, EFFECT_PRICE[r])
        e["effectType"] = "nukeExplosion"
        e["attributes"] = a
        nx[name] = e
        added.append(("nuke explosion (" + nt + ")", name, r, e["priceHard"]))

    with open(CATALOG, "w") as f:
        json.dump(c, f, indent=1)
    for row in added:
        print("%-28s %-16s %-9s %5d Pu  %6d Caps" % (row[0], row[1], row[2], row[3], row[3] * 45))


if __name__ == "__main__":
    main()
