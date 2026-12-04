#!/usr/bin/env python3
"""OPENLINKD Winter 2026 event cosmetics (original palettes, no art assets).

Adds two unpriced event items to cosmetics.json. They are never sold: the
Snowfall map skin is a free claim during December 2026 and the Holly Burst
nuke explosion is the reward for the "Play 10 public games" event challenge
(shop-api/src/events.js). Idempotent: rerunning rewrites the same entries.
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
CATALOG = os.path.join(HERE, "../../resources/public/openlinkd-cosmetics/cosmetics.json")


def base(name, rarity):
    return {"name": name, "affiliateCode": None, "product": None, "artist": "OPENLINKD",
            "rarity": rarity, "event": "winter2026"}


def main():
    with open(CATALOG) as f:
        c = json.load(f)
    eff = c.setdefault("effects", {})

    skin = base("snowfall_map", "epic")
    skin["effectType"] = "mapSkin"
    # Fresh snow on land, frozen steel-blue sea, icy highlands, white peaks.
    skin["attributes"] = {"type": "palette", "oceanColor": "#1d4466", "sandColor": "#cfe3ee",
                          "plainsColor": "#f4f8fb", "highlandColor": "#b9d3e6", "mountainColor": "#ffffff"}
    eff.setdefault("mapSkin", {})["snowfall_map"] = skin

    boom = base("holly_burst", "epic")
    boom["effectType"] = "nukeExplosion"
    # A festive firework burst: holly red, pine green, gold and snow white.
    boom["attributes"] = {"type": "sparkles", "nukeType": "atom",
                          "colors": ["#e63946", "#2a9d8f", "#ffd166", "#ffffff"],
                          "size": 210, "speed": 140, "thickness": 4, "transitionSpeed": 2, "density": 360}
    eff.setdefault("nukeExplosion", {})["holly_burst"] = boom

    with open(CATALOG, "w") as f:
        json.dump(c, f, indent=1)
    print("winter2026: effect:snowfall_map (mapSkin), effect:holly_burst (nukeExplosion atom)")


if __name__ == "__main__":
    main()
