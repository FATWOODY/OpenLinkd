/**
 * OPENLINKD phase 4: historical scenarios. Each is a scenario document
 * built in the browser on a stock map (EditorEngine.stockMapStart): its
 * nations are the powers of the year, their land grown over the map's land
 * from the stock map's own country anchors, then exported and started as
 * the editor's test play does (ScenarioExport, ScenarioStart). Single
 * player only. Borders are approximate: each power's land is the land
 * nearest (over land) to the anchors it held that year.
 */

import type { EditorCommand } from "@openfront/engine-api/EditorCommands";
import type { Difficulty } from "@openfront/engine-api/game/GameTypes";
import { GameMapType } from "@openfront/engine-api/game/Maps.gen";
import { isOwnable, type ScenarioDocument } from "./ScenarioDocument";

export type Power = "major" | "middle" | "minor";

export interface HistoricalNation {
  /** Short key, unique in the scenario. */
  key: string;
  name: string;
  /** A flag file in resources/flags (without .svg), or null. */
  flag: string | null;
  power: Power;
  playable: boolean;
  /** Stock map country names (manifest nations) this power held. */
  holds: string[];
  /** OPENLINKD team wars: the nation's side, an index into `sides`. */
  side?: number;
}

export interface HistoricalScenario {
  /** The scenario id the bundle carries (8 to 10 letters and digits). */
  id: string;
  year: number;
  title: string;
  blurb: string;
  map: GameMapType;
  nations: HistoricalNation[];
  /** Cities (CITY) each nation held, which seed its land with the countries. */
  at: Record<string, readonly string[]>;
  /**
   * OPENLINKD team wars: the sides, in team order (the first is the game's
   * Red team, the second Blue). Every nation has a side; the land of states
   * that stayed out of the war is left free.
   */
  sides?: readonly string[];
  /**
   * Extra land seeds in map tiles, by nation key, for maps without a fitted
   * projection. Seeds under `free` hold land for nobody (neutrals).
   */
  tiles?: Record<string, readonly (readonly [number, number])[]>;
}

/** Troops and gold each nation starts with, by its weight that year. */
export const POWER_START: Record<Power, { troops: number; gold: number }> = {
  major: { troops: 80_000, gold: 400_000 },
  middle: { troops: 45_000, gold: 200_000 },
  minor: { troops: 25_000, gold: 100_000 },
};

/** Longitude and latitude of the cities scenarios seed land from. */
const CITY: Record<string, readonly [number, number]> = {
  Paris: [2.3, 48.9],
  Lyon: [4.8, 45.8],
  Marseille: [5.4, 43.3],
  Rhineland: [7, 50.4],
  Strasbourg: [7.75, 48.6],
  Berlin: [13.4, 52.5],
  Konigsberg: [20.5, 54.7],
  Posen: [16.9, 52.4],
  Warsaw: [21, 52.2],
  Breslau: [17, 51.1],
  Munich: [11.6, 48.1],
  Hamburg: [10, 53.6],
  Cologne: [6.96, 50.9],
  Moscow: [37.6, 55.8],
  Petersburg: [30.3, 59.9],
  Kyiv: [30.5, 50.4],
  Vilnius: [25.3, 54.7],
  Riga: [24.1, 56.9],
  Tallinn: [24.7, 59.4],
  Kaunas: [23.9, 54.9],
  Minsk: [27.6, 53.9],
  Odessa: [30.7, 46.5],
  Tbilisi: [44.8, 41.7],
  Chisinau: [28.8, 47],
  Vienna: [16.4, 48.2],
  Prague: [14.4, 50.1],
  Budapest: [19, 47.5],
  Lviv: [24, 49.8],
  Krakow: [19.9, 50.1],
  Venice: [12.3, 45.4],
  Trieste: [13.8, 45.6],
  Zagreb: [16, 45.8],
  Sarajevo: [18.4, 43.9],
  Cluj: [23.6, 46.8],
  Constantinople: [29, 41],
  Belgrade: [20.5, 44.8],
  Bucharest: [26.1, 44.4],
  Athens: [23.7, 38],
  Thessaloniki: [22.9, 40.6],
  Sofia: [23.3, 42.7],
  Ankara: [32.9, 39.9],
  Damascus: [36.3, 33.5],
  Baghdad: [44.4, 33.3],
  Cairo: [31.2, 30],
  Tripoli: [13.2, 32.9],
  Tunis: [10.2, 36.8],
  Algiers: [3, 36.7],
  Jerusalem: [35.2, 31.8],
  Rabat: [-6.8, 34],
  Fez: [-5, 34],
  Tirana: [19.8, 41.3],
  London: [-0.1, 51.5],
  Edinburgh: [-3.2, 56],
  Dublin: [-6.3, 53.3],
  Madrid: [-3.7, 40.4],
  Barcelona: [2.2, 41.4],
  Seville: [-6, 37.4],
  Lisbon: [-9.1, 38.7],
  Stockholm: [18, 59.3],
  Helsinki: [25, 60.2],
  Oulu: [25.5, 65],
  Copenhagen: [12.6, 55.7],
  Oslo: [10.8, 59.9],
  Bergen: [5.3, 60.4],
  Trondheim: [10.4, 63.4],
  Milan: [9.2, 45.5],
  Rome: [12.5, 41.9],
  Naples: [14.3, 40.8],
  Palermo: [13.4, 38.1],
  // Southeast Asia (the Vietnam War).
  Hanoi: [105.85, 21.03],
  Haiphong: [106.68, 20.86],
  Vinh: [105.68, 18.67],
  "Dong Hoi": [106.6, 17.47],
  "Dien Bien Phu": [103.02, 21.39],
  "Lang Son": [106.76, 21.85],
  Hue: [107.59, 16.46],
  "Da Nang": [108.2, 16.05],
  "Chu Lai": [108.7, 15.4],
  "Qui Nhon": [109.2, 13.77],
  "Nha Trang": [109.19, 12.24],
  "Cam Ranh": [109.16, 11.9],
  Saigon: [106.7, 10.78],
  "Can Tho": [105.78, 10.03],
  "Kon Tum": [108.0, 14.35],
  "Tay Ninh": [106.1, 11.3],
  "Ca Mau": [105.15, 9.18],
  "Sam Neua": [104.05, 20.42],
  "Plain of Jars": [103.18, 19.45],
  Vientiane: [102.6, 17.97],
  Nanning: [108.37, 22.82],
  Bangkok: [100.5, 13.75],
  "Chiang Mai": [98.98, 18.79],
  Manila: [120.98, 14.6],
  "Clark Field": [120.56, 15.19],
};

/**
 * Longitude and latitude to tiles, fitted to the stock map's own country
 * anchors (Mercator, within about 50 tiles), by map.
 */
const PROJECTION: Partial<
  Record<GameMapType, { ax: number; bx: number; ay: number; by: number }>
> = {
  [GameMapType.Europe]: { ax: 40.078, bx: 1004.8, ay: -1414.33, by: 2340.11 },
  // Fitted to the small island and city anchors (Singapore, Hong Kong,
  // Guam, Brunei, Palau, Timor-Leste), within about 35 tiles.
  [GameMapType.SoutheastAsia]: {
    ax: 46.131,
    bx: -4260.01,
    ay: -2624.99,
    by: 1172.02,
  },
};

export function project(
  map: GameMapType,
  lon: number,
  lat: number,
): [number, number] | null {
  const p = PROJECTION[map];
  if (p === undefined) return null;
  const merc = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  return [p.ax * lon + p.bx, p.ay * merc + p.by];
}

export function cityNames(): string[] {
  return Object.keys(CITY);
}

// How far (in tiles, over land) a power's land reaches from its anchors.
const MAX_REACH = 420;

const n = (
  key: string,
  name: string,
  flag: string | null,
  power: Power,
  playable: boolean,
  holds: string[],
): HistoricalNation => ({ key, name, flag, power, playable, holds });

export const HISTORICAL_SCENARIOS: readonly HistoricalScenario[] = [
  {
    id: "olhist1805",
    year: 1805,
    title: "Age of Napoleon",
    blurb:
      "Europe on the eve of Austerlitz. France dominates the west, Britain rules the seas, and the old monarchies gather against Napoleon.",
    map: GameMapType.Europe,
    at: {
      fra: ["Paris", "Lyon", "Marseille", "Rhineland"],
      pru: ["Berlin", "Konigsberg", "Posen", "Warsaw", "Breslau"],
      rus: ["Moscow", "Petersburg", "Kyiv", "Vilnius", "Riga", "Odessa"],
      aut: [
        "Vienna",
        "Prague",
        "Budapest",
        "Lviv",
        "Krakow",
        "Venice",
        "Zagreb",
      ],
      ott: [
        "Constantinople",
        "Belgrade",
        "Bucharest",
        "Athens",
        "Ankara",
        "Damascus",
        "Baghdad",
        "Cairo",
        "Tripoli",
        "Tunis",
        "Algiers",
        "Sofia",
      ],
      gbr: ["London", "Edinburgh", "Dublin"],
      esp: ["Madrid", "Barcelona", "Seville"],
      swe: ["Stockholm", "Helsinki", "Oulu"],
      ita: ["Milan"],
      dkn: ["Copenhagen", "Oslo", "Bergen", "Trondheim"],
      por: ["Lisbon"],
      mar: ["Fez"],
      bav: ["Munich"],
    },
    nations: [
      n("fra", "French Empire", "Napoleon", "major", true, [
        "France",
        "Belgium",
        "Netherlands",
        "Monaco",
        "Switzerland",
      ]),
      n("gbr", "United Kingdom", "gb", "major", true, [
        "England",
        "Scotland",
        "Wales",
        "Northern Ireland",
        "Ireland",
      ]),
      n("aut", "Austrian Empire", "Habsburg Austria", "major", true, [
        "Austria",
        "Czechia",
        "Hungary",
        "Slovakia",
        "Croatia",
      ]),
      n("pru", "Kingdom of Prussia", "prussia", "major", true, [
        "Germany",
        "Poland",
      ]),
      n("rus", "Russian Empire", "Romanov Russia", "major", true, [
        "Russia",
        "Ukraine",
        "Belarus",
        "Lithuania",
        "Latvia",
        "Estonia",
        "Georgia",
        "Kazakhstan",
      ]),
      n("ott", "Ottoman Empire", "Ottoman Empire", "major", true, [
        "Türkiye",
        "Greece",
        "Bulgaria",
        "Serbia",
        "Bosnia and Herzegovina",
        "Albania",
        "Romania",
        "Syria",
        "Iraq",
        "Lebanon",
        "Israel",
        "Jordan",
        "Egypt",
        "Libya",
        "Tunisia",
        "Algeria",
      ]),
      n("esp", "Kingdom of Spain", "spanish_empire", "middle", true, [
        "Spain",
        "Andorra",
      ]),
      n("swe", "Kingdom of Sweden", "Swedish Empire", "middle", true, [
        "Sweden",
        "Finland",
      ]),
      n("ita", "Kingdom of Italy", "it", "middle", false, ["Italy"]),
      n("dkn", "Denmark-Norway", "dk", "middle", false, [
        "Denmark",
        "Norway",
        "Iceland",
      ]),
      n("por", "Kingdom of Portugal", "kingdom_of_portugal", "minor", false, [
        "Portugal",
      ]),
      n("mar", "Sultanate of Morocco", "ma", "minor", false, ["Morocco"]),
      n("bav", "Electorate of Bavaria", null, "minor", false, []),
    ],
  },
  {
    id: "olhist1914",
    year: 1914,
    title: "The Great War",
    blurb:
      "Summer 1914. The Central Powers face the Entente, and the neutral states watch the guns of August.",
    map: GameMapType.Europe,
    at: {
      ger: [
        "Berlin",
        "Konigsberg",
        "Posen",
        "Breslau",
        "Munich",
        "Hamburg",
        "Strasbourg",
        "Cologne",
      ],
      aus: [
        "Vienna",
        "Prague",
        "Budapest",
        "Lviv",
        "Krakow",
        "Trieste",
        "Zagreb",
        "Sarajevo",
        "Cluj",
      ],
      rus: [
        "Moscow",
        "Petersburg",
        "Kyiv",
        "Warsaw",
        "Vilnius",
        "Helsinki",
        "Odessa",
        "Tbilisi",
        "Riga",
      ],
      fra: ["Paris", "Lyon", "Marseille", "Algiers", "Tunis", "Rabat"],
      gbr: ["London", "Edinburgh", "Dublin", "Cairo"],
      ita: ["Milan", "Rome", "Naples", "Tripoli", "Palermo"],
      ott: ["Constantinople", "Ankara", "Damascus", "Baghdad", "Jerusalem"],
      srb: ["Belgrade"],
      rom: ["Bucharest"],
      bul: ["Sofia"],
      gre: ["Athens", "Thessaloniki"],
      esp: ["Madrid", "Barcelona", "Seville"],
      swe: ["Stockholm"],
      nor: ["Oslo", "Bergen", "Trondheim"],
      dnk: ["Copenhagen"],
      por: ["Lisbon"],
    },
    nations: [
      n("ger", "German Empire", "German Empire", "major", true, ["Germany"]),
      n("aus", "Austria-Hungary", "austria-hungary", "major", true, [
        "Austria",
        "Hungary",
        "Czechia",
        "Slovakia",
        "Croatia",
        "Bosnia and Herzegovina",
      ]),
      n("rus", "Russian Empire", "Romanov Russia", "major", true, [
        "Russia",
        "Ukraine",
        "Belarus",
        "Poland",
        "Lithuania",
        "Latvia",
        "Estonia",
        "Finland",
        "Georgia",
        "Kazakhstan",
      ]),
      n("fra", "French Republic", "fr", "major", true, [
        "France",
        "Monaco",
        "Algeria",
        "Tunisia",
        "Morocco",
      ]),
      n("gbr", "British Empire", "gb", "major", true, [
        "England",
        "Scotland",
        "Wales",
        "Northern Ireland",
        "Ireland",
        "Egypt",
      ]),
      n("ita", "Kingdom of Italy", "it", "major", true, ["Italy", "Libya"]),
      n("ott", "Ottoman Empire", "Ottoman Empire", "major", true, [
        "Türkiye",
        "Syria",
        "Iraq",
        "Lebanon",
        "Israel",
        "Jordan",
      ]),
      n("srb", "Kingdom of Serbia", "rs", "minor", true, ["Serbia"]),
      n("rom", "Kingdom of Romania", "ro", "middle", false, ["Romania"]),
      n("bul", "Kingdom of Bulgaria", "bg", "minor", false, ["Bulgaria"]),
      n("gre", "Kingdom of Greece", "gr", "minor", false, ["Greece"]),
      n("alb", "Principality of Albania", "al", "minor", false, ["Albania"]),
      n("esp", "Kingdom of Spain", "es", "middle", false, ["Spain", "Andorra"]),
      n("por", "Portuguese Republic", "pt", "minor", false, ["Portugal"]),
      n("swe", "Kingdom of Sweden", "se", "minor", false, ["Sweden"]),
      n("nor", "Kingdom of Norway", "no", "minor", false, ["Norway"]),
      n("dnk", "Kingdom of Denmark", "dk", "minor", false, [
        "Denmark",
        "Iceland",
      ]),
      n("ned", "Netherlands", "nl", "minor", false, ["Netherlands"]),
      n("bel", "Kingdom of Belgium", "be", "minor", false, ["Belgium"]),
      n("sui", "Switzerland", "ch", "minor", false, ["Switzerland"]),
    ],
  },
  {
    id: "olhist1939",
    year: 1939,
    title: "The Gathering Storm",
    blurb:
      "September 1939. Germany has swallowed Austria and Czechoslovakia, Poland stands in the way, and the great powers choose sides.",
    map: GameMapType.Europe,
    at: {
      ger: [
        "Berlin",
        "Konigsberg",
        "Breslau",
        "Munich",
        "Hamburg",
        "Cologne",
        "Vienna",
        "Prague",
      ],
      pol: ["Warsaw", "Krakow", "Lviv", "Vilnius", "Posen"],
      sov: ["Moscow", "Petersburg", "Kyiv", "Minsk", "Odessa", "Tbilisi"],
      fra: [
        "Paris",
        "Lyon",
        "Marseille",
        "Strasbourg",
        "Algiers",
        "Tunis",
        "Rabat",
      ],
      gbr: ["London", "Edinburgh", "Cairo", "Jerusalem"],
      ita: ["Milan", "Rome", "Naples", "Palermo", "Tripoli", "Tirana"],
      hun: ["Budapest"],
      rom: ["Bucharest", "Cluj", "Chisinau"],
      yug: ["Belgrade", "Zagreb", "Sarajevo"],
      bul: ["Sofia"],
      gre: ["Athens", "Thessaloniki"],
      tur: ["Ankara", "Constantinople"],
      esp: ["Madrid", "Barcelona", "Seville"],
      fin: ["Helsinki", "Oulu"],
      bal: ["Riga", "Tallinn", "Kaunas"],
      swe: ["Stockholm"],
      nor: ["Oslo", "Bergen", "Trondheim"],
      dnk: ["Copenhagen"],
      por: ["Lisbon"],
      irl: ["Dublin"],
    },
    nations: [
      n("ger", "Germany", "de", "major", true, [
        "Germany",
        "Austria",
        "Czechia",
      ]),
      n("pol", "Poland", "pl", "middle", true, ["Poland"]),
      n("sov", "Soviet Union", "Russian SSR", "major", true, [
        "Russia",
        "Ukraine",
        "Belarus",
        "Georgia",
        "Kazakhstan",
      ]),
      n("fra", "France", "fr", "major", true, [
        "France",
        "Monaco",
        "Algeria",
        "Tunisia",
        "Morocco",
        "Syria",
        "Lebanon",
      ]),
      n("gbr", "United Kingdom", "gb", "major", true, [
        "England",
        "Scotland",
        "Wales",
        "Northern Ireland",
        "Egypt",
        "Israel",
        "Jordan",
      ]),
      n("ita", "Kingdom of Italy", "it", "major", true, [
        "Italy",
        "Albania",
        "Libya",
      ]),
      n("svk", "Slovak Republic", "sk", "minor", false, ["Slovakia"]),
      n("hun", "Kingdom of Hungary", "Kingdom of Hungary", "minor", false, [
        "Hungary",
      ]),
      n("rom", "Kingdom of Romania", "ro", "middle", false, ["Romania"]),
      n("yug", "Yugoslavia", "yugoslavia", "middle", false, [
        "Serbia",
        "Croatia",
        "Bosnia and Herzegovina",
      ]),
      n("bul", "Kingdom of Bulgaria", "bg", "minor", false, ["Bulgaria"]),
      n("gre", "Kingdom of Greece", "gr", "minor", false, ["Greece"]),
      n("tur", "Turkey", "tr", "middle", false, ["Türkiye"]),
      n("irq", "Kingdom of Iraq", "Kingdom of Iraq", "minor", false, ["Iraq"]),
      n("esp", "Spain", "es", "middle", false, ["Spain", "Andorra"]),
      n("por", "Portugal", "pt", "minor", false, ["Portugal"]),
      n("irl", "Ireland", "ie", "minor", false, ["Ireland"]),
      n("swe", "Sweden", "se", "minor", false, ["Sweden"]),
      n("nor", "Norway", "no", "minor", false, ["Norway"]),
      n("fin", "Finland", "fi", "minor", false, ["Finland"]),
      n("dnk", "Denmark", "dk", "minor", false, ["Denmark", "Iceland"]),
      n("ned", "Netherlands", "nl", "minor", false, ["Netherlands"]),
      n("bel", "Belgium", "be", "minor", false, ["Belgium"]),
      n("sui", "Switzerland", "ch", "minor", false, ["Switzerland"]),
      n("bal", "Baltic States", "lt", "minor", false, [
        "Lithuania",
        "Latvia",
        "Estonia",
      ]),
    ],
  },
];

/**
 * OPENLINKD team wars: a single player scenario's nations on two sides, the
 * neutrals left out (their land stays free). `playable` lists the nations
 * humans may take; the rest are played by the AI for their side.
 */
function teamWar(
  base: HistoricalScenario,
  o: {
    id: string;
    title: string;
    blurb: string;
    sides: readonly string[];
    side: Record<string, number>;
    playable: readonly string[];
  },
): HistoricalScenario {
  const nations = base.nations
    .filter((h) => o.side[h.key] !== undefined)
    .map((h) => ({
      ...h,
      side: o.side[h.key],
      playable: o.playable.includes(h.key),
    }));
  const keys = new Set(nations.map((h) => h.key));
  return {
    ...base,
    id: o.id,
    title: o.title,
    blurb: o.blurb,
    sides: o.sides,
    nations,
    at: Object.fromEntries(
      Object.entries(base.at).filter(([k]) => keys.has(k)),
    ),
  };
}

const byYear = (year: number) =>
  HISTORICAL_SCENARIOS.find((s) => s.year === year)!;

const t = (
  key: string,
  name: string,
  flag: string | null,
  power: Power,
  playable: boolean,
  side: number,
  holds: string[],
): HistoricalNation => ({ key, name, flag, power, playable, holds, side });

/**
 * OPENLINKD team wars: multiplayer (and single player) scenarios where every
 * nation fights for a side. Humans pick a nation; the rest are AI, allied
 * with their side.
 */
export const TEAM_SCENARIOS: readonly HistoricalScenario[] = [
  teamWar(byYear(1914), {
    id: "olteam1914",
    title: "World War I: Entente vs Central Powers",
    blurb:
      "1914 borders, with each power on the side it ended up fighting for. Neutral states are free land.",
    sides: ["Entente", "Central Powers"],
    side: {
      rus: 0,
      fra: 0,
      gbr: 0,
      ita: 0,
      srb: 0,
      rom: 0,
      gre: 0,
      bel: 0,
      por: 0,
      ger: 1,
      aus: 1,
      ott: 1,
      bul: 1,
    },
    playable: [
      "rus",
      "fra",
      "gbr",
      "ita",
      "srb",
      "rom",
      "ger",
      "aus",
      "ott",
      "bul",
    ],
  }),
  teamWar(byYear(1939), {
    id: "olteam1939",
    title: "World War II: Allies vs Axis",
    blurb:
      "1939 borders, with the sides as they stood in 1941. Neutral states are free land.",
    sides: ["Allies", "Axis"],
    side: {
      gbr: 0,
      fra: 0,
      sov: 0,
      pol: 0,
      yug: 0,
      gre: 0,
      nor: 0,
      ned: 0,
      bel: 0,
      bal: 0,
      ger: 1,
      ita: 1,
      hun: 1,
      rom: 1,
      bul: 1,
      fin: 1,
      svk: 1,
    },
    playable: [
      "gbr",
      "fra",
      "sov",
      "pol",
      "yug",
      "ger",
      "ita",
      "hun",
      "rom",
      "fin",
    ],
  }),
  {
    id: "olgulf1991",
    year: 1991,
    title: "Middle East: The Gulf War",
    blurb:
      "January 1991. Iraq holds Kuwait; the US-led coalition gathers in Arabia. Iraq's side adds the states that backed it, as a what-if. Iran and the rest are free land.",
    map: GameMapType.MiddleEast,
    sides: ["Iraq and backers", "Coalition"],
    at: {},
    // The stock map's anchors are its 1920s states; these place the 1991
    // ones (and keep Iran and Israel out of the war).
    tiles: {
      irq: [
        [960, 555],
        [1155, 735],
      ],
      sau: [
        [1035, 1176],
        [900, 1515],
        [615, 1410],
        [1200, 1500],
      ],
      usa: [[1308, 1047]],
      syr: [[450, 510]],
      free: [
        [1100, 250],
        [1065, 120],
        [1410, 330],
        [1035, 450],
        [1200, 675],
        [1500, 540],
        [1590, 780],
        [355, 630],
      ],
    },
    nations: [
      t("irq", "Iraq", "iq", "major", true, 0, [
        "Kingdom of Iraq",
        "Emirate of Kuwait",
      ]),
      t("yem", "Yemen", "ye", "middle", true, 0, [
        "Kingdom of Yemen",
        "Aden Protectorate",
      ]),
      t("sud", "Sudan", "sd", "middle", true, 0, ["Anglo-Egyptian Sudan"]),
      t("jor", "Jordan", "jo", "minor", true, 0, ["Palestine Mandate"]),
      t("sau", "Saudi Arabia", "sa", "major", true, 1, [
        "Sultanate of Nejd",
        "Kingdom of Hejaz",
        "Rashidi Emirate",
        "Emirate of Asir",
      ]),
      t("usa", "US-led Coalition", "us", "major", true, 1, [
        "Qatar",
        "Trucial States",
      ]),
      t("egy", "Egypt", "eg", "middle", true, 1, ["Kingdom of Egypt"]),
      t("syr", "Syria", "sy", "middle", true, 1, ["Kingdom of Syria"]),
      t("tur", "Turkey", "tr", "middle", false, 1, ["Ottoman Empire"]),
      t("gcc", "Gulf States", "om", "minor", false, 1, [
        "Sultanate of Muscat",
        "Imamate of Oman",
      ]),
    ],
  },
  {
    id: "olviet1965",
    year: 1965,
    title: "The Vietnam War",
    blurb:
      "1965. North Vietnam, the Viet Cong, the Pathet Lao and China against South Vietnam, US forces, Thailand and the Philippines. Cambodia and the rest are free land.",
    map: GameMapType.SoutheastAsia,
    sides: ["North Vietnam and allies", "South Vietnam and allies"],
    at: {
      nvn: [
        "Hanoi",
        "Haiphong",
        "Vinh",
        "Dong Hoi",
        "Dien Bien Phu",
        "Lang Son",
      ],
      vcg: ["Tay Ninh", "Ca Mau", "Kon Tum"],
      lao: ["Sam Neua", "Plain of Jars"],
      chn: ["Nanning"],
      svn: ["Saigon", "Hue", "Can Tho", "Nha Trang", "Qui Nhon"],
      usa: ["Da Nang", "Chu Lai", "Cam Ranh"],
      tha: ["Bangkok", "Chiang Mai"],
      phi: ["Manila", "Clark Field"],
      rla: ["Vientiane"],
    },
    // Fitted cities miss by up to 35 tiles; these hold southern China for
    // China and the Laotian panhandle for the royal government.
    tiles: {
      chn: [
        [600, 20],
        [480, 40],
      ],
      rla: [
        [540, 390],
        [600, 470],
      ],
    },
    nations: [
      t("nvn", "North Vietnam", "vn", "major", true, 0, []),
      t("vcg", "Viet Cong", "Communist flag", "middle", true, 0, []),
      t("lao", "Pathet Lao", "la", "minor", true, 0, ["Laos"]),
      t("chn", "China", "cn", "major", true, 0, ["China"]),
      t("svn", "South Vietnam", "South Vietnam", "major", true, 1, ["Vietnam"]),
      t("usa", "US Forces", "us", "major", true, 1, []),
      t("tha", "Thailand", "th", "middle", true, 1, ["Thailand"]),
      t("phi", "Philippines", "ph", "middle", true, 1, ["Philippines"]),
      t("rla", "Royal Laos", null, "minor", false, 1, []),
    ],
  },
];

/** Any scenario by id, single player or team. */
export function scenarioById(id: string): HistoricalScenario | undefined {
  return [...HISTORICAL_SCENARIOS, ...TEAM_SCENARIOS].find((s) => s.id === id);
}

/**
 * The commands that put a team scenario's nations on their sides (sent
 * after the document, into the Team engine the export starts).
 */
export function teamCommands(s: HistoricalScenario): EditorCommand[] {
  if (s.sides === undefined) return [];
  return s.nations.map((h) => ({
    type: "set_nation" as const,
    id: nationId(s, h.key),
    team: h.side ?? 0,
  }));
}

/** The engine id of a scenario nation: letters and digits, 9 or 10 long. */
export function nationId(s: HistoricalScenario, key: string): string {
  return `h${s.year}${key}`.replace(/[^A-Za-z0-9]/g, "").slice(0, 10);
}

/**
 * Grows each owner's land from its anchors over ownable land, nearest
 * first (a multi-source breadth-first fill, so seas separate powers).
 * `owner` 0 anchors hold land for nobody. Returns per tile: 0 for nobody,
 * else the anchor's owner.
 */
export function growTerritory(
  terrain: Uint8Array,
  width: number,
  height: number,
  anchors: readonly { x: number; y: number; owner: number }[],
  maxReach = MAX_REACH,
): Uint16Array {
  const size = width * height;
  const NONE = 0xffff;
  const claim = new Uint16Array(size).fill(NONE);
  const dist = new Uint16Array(size);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  for (const a of anchors) {
    const t = nearestOwnable(terrain, width, height, a.x, a.y);
    if (t < 0 || claim[t] !== NONE) continue;
    claim[t] = a.owner;
    queue[tail++] = t;
  }
  while (head < tail) {
    const t = queue[head++];
    const d = dist[t];
    if (d >= maxReach) continue;
    const x = t % width;
    const o = claim[t];
    const next = [
      x > 0 ? t - 1 : -1,
      x < width - 1 ? t + 1 : -1,
      t >= width ? t - width : -1,
      t + width < size ? t + width : -1,
    ];
    for (const u of next) {
      if (u < 0 || claim[u] !== NONE || !isOwnable(terrain[u])) continue;
      claim[u] = o;
      dist[u] = d + 1;
      queue[tail++] = u;
    }
  }
  const out = new Uint16Array(size);
  for (let t = 0; t < size; t++) out[t] = claim[t] === NONE ? 0 : claim[t];
  return out;
}

/** The ownable tile nearest (x, y) within 40 tiles, or -1. */
function nearestOwnable(
  terrain: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  const cx = Math.round(x);
  const cy = Math.round(y);
  for (let r = 0; r <= 40; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const px = cx + dx;
        const py = cy + dy;
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        const t = py * width + px;
        if (isOwnable(terrain[t])) return t;
      }
    }
  }
  return -1;
}

/**
 * Fills a stock map document with the scenario: its nations, their land,
 * and the chosen difficulty. Stock countries no power held are anchors for
 * nobody, so their land stays free.
 */
export function populateScenario(
  doc: ScenarioDocument,
  s: HistoricalScenario,
  countries: readonly { name: string; coordinates?: [number, number] }[],
  difficulty: Difficulty,
): void {
  doc.meta = { name: `${s.year}: ${s.title}`, description: s.blurb };
  doc.nations = s.nations.map((h) => ({
    id: nationId(s, h.key),
    name: h.name,
    flag: h.flag,
    troops: POWER_START[h.power].troops,
    gold: POWER_START[h.power].gold,
    playable: h.playable,
  }));
  const ownerOf = new Map<string, number>();
  s.nations.forEach((h, i) => h.holds.forEach((c) => ownerOf.set(c, i + 1)));
  const seeds = s.nations.flatMap((h, i) =>
    (s.at[h.key] ?? []).flatMap((city) => {
      const ll = CITY[city];
      const xy = ll === undefined ? null : project(s.map, ll[0], ll[1]);
      return xy === null ? [] : [{ x: xy[0], y: xy[1], owner: i + 1 }];
    }),
  );
  const tileSeeds = Object.entries(s.tiles ?? {}).flatMap(([key, xys]) => {
    const owner =
      key === "free" ? 0 : s.nations.findIndex((h) => h.key === key) + 1;
    if (key !== "free" && owner === 0) {
      throw new Error(`${s.id}: tile seeds for unknown nation ${key}`);
    }
    return xys.map(([x, y]) => ({ x, y, owner }));
  });
  const countryAnchors = countries.flatMap((c) =>
    c.coordinates === undefined
      ? []
      : [
          {
            x: c.coordinates[0],
            y: c.coordinates[1],
            owner: ownerOf.get(c.name) ?? 0,
          },
        ],
  );
  // Cities first: where a city and a country anchor share a tile, the
  // city's holder that year wins.
  doc.owners = growTerritory(doc.terrain, doc.width, doc.height, [
    ...seeds,
    ...tileSeeds,
    ...countryAnchors,
  ]);
  doc.structures = [];
  doc.config = { ...doc.config, difficulty };
}
