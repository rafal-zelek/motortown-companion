// Made-up catalogs and releases, taken from the reviewed prototype.
type Text<T = string> = { en: T; pl: T };
type Mod = {
  repo: string;
  name: string;
  homepage?: string;
  glyph: string;
  colors: string[];
  version: string;
  mb: number;
  native: boolean;
  vt: [number, number, string];
  summary: Text;
  description: Text;
  changes: Text<string[]>;
  shots: { image: string; caption: Text }[];
  versions: { version: string; date: string; notes: string[] }[];
};

export const mods: Record<
  "gps" | "dimmer" | "cargo" | "pace" | "long" | "eight",
  Mod
> = {
  gps: {
    repo: "rafal-zelek/motortown-companion",
    name: "GPS Integration",
    homepage:
      "https://github.com/rafal-zelek/motortown-companion/tree/main/mods/gps",
    glyph: "navigation",
    colors: ["#7b5cf0", "#4527b8"],
    version: "1.2.0",
    mb: 7.8,
    native: true,
    vt: [0, 70, "2026-12-28"],
    summary: {
      en: "Sets your in-game waypoint from Companion.",
      pl: "Ustawia znacznik w grze z poziomu Companion.",
    },
    description: {
      en: "Pick a place in Companion and the mod sets your waypoint there in the game.\n\nWhile the in-game phone has focus, the mod blocks gamepad input, so you don’t steer by accident.",
      pl: "Wybierz miejsce w Companion, a mod ustawi tam Twój znacznik w grze.\n\nGdy telefon w grze jest aktywny, mod blokuje pada, żeby nie skręcić przypadkiem.",
    },
    changes: {
      en: [
        "Sets your personal waypoint on the map",
        "Reads the position of your vehicle",
        "Blocks gamepad input while the in-game phone has focus",
      ],
      pl: [
        "Ustawia Twój znacznik na mapie",
        "Odczytuje położenie pojazdu",
        "Blokuje pada, gdy telefon w grze jest aktywny",
      ],
    },
    shots: [
      {
        image: "gps-dash",
        caption: {
          en: "Your waypoint on the GPS in the dashboard",
          pl: "Twój znacznik na GPS w desce rozdzielczej",
        },
      },
      {
        image: "map",
        caption: {
          en: "The same marker on the game map",
          pl: "Ten sam znacznik na mapie gry",
        },
      },
      {
        image: "phone",
        caption: {
          en: "Pick a destination on your phone",
          pl: "Wybierz cel na telefonie",
        },
      },
    ],
    versions: [
      {
        version: "1.2.0",
        date: "2026-12-27",
        notes: [
          "Markers appear faster after you change the destination",
          "Fixes a gamepad that stayed off after the phone went to sleep",
        ],
      },
      {
        version: "1.1.0",
        date: "2026-11-30",
        notes: ["Works in multiplayer"],
      },
      {
        version: "1.0.0",
        date: "2026-11-02",
        notes: ["First version"],
      },
    ],
  },
  dimmer: {
    repo: "example-garage/motortown-mods",
    name: "Dash Dimmer",
    homepage:
      "https://github.com/example-garage/motortown-mods/tree/main/dash-dimmer",
    glyph: "gauge",
    colors: ["#2f7fd8", "#173f86"],
    version: "1.4.0",
    mb: 1.2,
    native: false,
    vt: [0, 70, "2026-12-21"],
    summary: {
      en: "Dims the dashboard lights when it gets dark.",
      pl: "Przyciemnia podświetlenie deski po zmroku.",
    },
    description: {
      en: "Bright gauges make it hard to see the road at night. Dash Dimmer turns them down after sunset and back up in the morning.\n\nYou can set the brightness for each vehicle separately.",
      pl: "Jasne zegary utrudniają jazdę w nocy. Dash Dimmer przyciemnia je po zachodzie słońca i rozjaśnia rano.\n\nJasność możesz ustawić osobno dla każdego pojazdu.",
    },
    changes: {
      en: [
        "Changes the brightness of gauges and buttons",
        "Adds a slider to the vehicle menu",
      ],
      pl: [
        "Zmienia jasność zegarów i przycisków",
        "Dodaje suwak w menu pojazdu",
      ],
    },
    shots: [
      {
        image: "night-dim",
        caption: {
          en: "With Dash Dimmer",
          pl: "Z Dash Dimmer",
        },
      },
      {
        image: "night-bright",
        caption: {
          en: "Without it",
          pl: "Bez niego",
        },
      },
      {
        image: "slider",
        caption: {
          en: "Brightness slider",
          pl: "Suwak jasności",
        },
      },
    ],
    versions: [
      {
        version: "1.4.0",
        date: "2026-12-21",
        notes: [
          "Separate brightness for each vehicle",
          "Smoother change at sunset",
        ],
      },
      {
        version: "1.3.1",
        date: "2026-12-02",
        notes: ["Fixes flickering in buses"],
      },
      {
        version: "1.3.0",
        date: "2026-11-18",
        notes: ["Adds the slider"],
      },
    ],
  },
  cargo: {
    repo: "example-garage/motortown-mods",
    name: "Cargo Checklist",
    glyph: "clipboard-list",
    colors: ["#ea8a2f", "#a84612"],
    version: "0.9.2",
    mb: 0.6,
    native: false,
    vt: [0, 70, "2026-12-19"],
    summary: {
      en: "Shows what you’re carrying and where it goes.",
      pl: "Pokazuje, co wieziesz i dokąd.",
    },
    description: {
      en: "A small list in the corner of the screen shows each load, its destination and how much time is left.\n\nThe list hides when you’re not carrying anything.",
      pl: "Mała lista w rogu ekranu pokazuje każdy ładunek, jego cel i pozostały czas.\n\nLista znika, gdy niczego nie wieziesz.",
    },
    changes: {
      en: ["Adds a list to the screen", "Reads your current deliveries"],
      pl: ["Dodaje listę na ekranie", "Odczytuje Twoje bieżące dostawy"],
    },
    shots: [
      {
        image: "cargo",
        caption: {
          en: "The list during a delivery",
          pl: "Lista podczas dostawy",
        },
      },
      {
        image: "map",
        caption: {
          en: "Delivery points on the map",
          pl: "Miejsca dostaw na mapie",
        },
      },
    ],
    versions: [
      {
        version: "0.9.2",
        date: "2026-12-19",
        notes: ["Shows the remaining time"],
      },
      {
        version: "0.9.0",
        date: "2026-12-05",
        notes: ["First public version"],
      },
    ],
  },
  pace: {
    repo: "example-rally/co-driver",
    name: "Pace Notes",
    glyph: "flag",
    colors: ["#d63f5c", "#7d1a3a"],
    version: "2.0.1",
    mb: 3.4,
    native: false,
    vt: [0, 69, "2026-12-15"],
    summary: {
      en: "Warns you about the next corner, like a rally co-driver.",
      pl: "Uprzedza o następnym zakręcie jak pilot rajdowy.",
    },
    description: {
      en: "Arrows show how sharp the next corner is before you can see it.",
      pl: "Strzałki pokazują, jak ostry jest następny zakręt, zanim go zobaczysz.",
    },
    changes: {
      en: [
        "Adds corner arrows to the screen",
        "Reads the position of your vehicle",
      ],
      pl: ["Dodaje strzałki na ekranie", "Odczytuje położenie pojazdu"],
    },
    shots: [
      {
        image: "pace",
        caption: {
          en: "A sharp right in 120 metres",
          pl: "Ostry prawy za 120 metrów",
        },
      },
      {
        image: "map",
        caption: {
          en: "Corners along the route",
          pl: "Zakręty na trasie",
        },
      },
    ],
    versions: [
      {
        version: "2.0.1",
        date: "2026-12-15",
        notes: ["Earlier warnings at high speed"],
      },
      {
        version: "2.0.0",
        date: "2026-12-01",
        notes: ["New arrows"],
      },
    ],
  },
  long: {
    repo: "example-longhaul-logistics-collective/motortown-quality-of-life-mods",
    name: "Automatic Headlight, Wiper and Hazard Light Assistant Deluxe",
    homepage: "https://example.com/headlight-assistant",
    glyph: "sliders-horizontal",
    colors: ["#1f9c8a", "#0d5a63"],
    version: "10.12.103",
    mb: 12.4,
    native: true,
    vt: [0, 70, "2026-12-20"],
    summary: {
      en: "Switches headlights, wipers and hazard lights on by itself when it gets dark, starts to rain or you stop on the hard shoulder of a motorway.",
      pl: "Sam włącza światła, wycieraczki i światła awaryjne, gdy robi się ciemno, zaczyna padać albo zatrzymujesz się na poboczu autostrady i dróg.",
    },
    description: {
      en: "The mod watches the time of day, the weather and your speed, and flips the switches for you.",
      pl: "Mod obserwuje porę dnia, pogodę i prędkość, a potem sam przełącza włączniki.",
    },
    changes: {
      en: [
        "Operates the light and wiper switches of your vehicle",
        "Reads the weather and the time of day",
      ],
      pl: [
        "Obsługuje włączniki świateł i wycieraczek w pojeździe",
        "Odczytuje pogodę i porę dnia",
      ],
    },
    shots: [],
    versions: [
      {
        version: "10.12.103",
        date: "2026-12-20",
        notes: ["Hazard lights switch off again when you drive away"],
      },
    ],
  },
  eight: {
    repo: "example-longhaul-logistics-collective/motortown-quality-of-life-mods",
    name: "Scenic Routes",
    homepage:
      "https://github.com/example-longhaul-logistics-collective/motortown-quality-of-life-mods",
    glyph: "route",
    colors: ["#3d9a4f", "#1d5a3a"],
    version: "3.1.0",
    mb: 5.1,
    native: false,
    vt: [0, 70, "2026-12-18"],
    summary: {
      en: "Suggests the prettier road when you’re not in a hurry.",
      pl: "Podpowiada ładniejszą drogę, gdy się nie spieszysz.",
    },
    description: {
      en: "Eight screenshots, the most a catalog may list.",
      pl: "Osiem zrzutów ekranu, czyli tyle, ile najwyżej może podać katalog.",
    },
    changes: {
      en: ["Adds a second route to the GPS"],
      pl: ["Dodaje drugą trasę na GPS"],
    },
    shots: [
      {
        image: "gps-dash",
        caption: {
          en: "The scenic route on the GPS in the dashboard, next to the fastest one, with the extra time it takes shown under the map",
          pl: "Trasa widokowa na GPS w desce rozdzielczej obok najszybszej, z dodatkowym czasem przejazdu pod mapą",
        },
      },
      {
        image: "map",
        caption: {
          en: "Both routes on the map",
          pl: "Obie trasy na mapie",
        },
      },
      {
        image: "phone",
        caption: {
          en: "Choosing on the phone",
          pl: "Wybór na telefonie",
        },
      },
      {
        image: "night-dim",
        caption: {
          en: "At night",
          pl: "Nocą",
        },
      },
      {
        image: "cargo",
        caption: {
          en: "With a delivery",
          pl: "Z dostawą",
        },
      },
      {
        image: "pace",
        caption: {
          en: "On a mountain road",
          pl: "Na górskiej drodze",
        },
      },
      {
        image: "slider",
        caption: {
          en: "How scenic do you want it",
          pl: "Jak bardzo widokowo",
        },
      },
      {
        image: "night-bright",
        caption: {
          en: "Before sunrise",
          pl: "Przed wschodem słońca",
        },
      },
    ],
    versions: [
      {
        version: "3.1.0",
        date: "2026-12-18",
        notes: ["Avoids toll roads"],
      },
    ],
  },
};
