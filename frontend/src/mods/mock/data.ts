// Made-up catalogs and releases, taken from the reviewed prototype.
export const mods = {
  "gps": {
    "repo": "rafal-zelek/motortown-companion",
    "name": "GPS Integration",
    "glyph": "navigation",
    "colors": [
      "#7b5cf0",
      "#4527b8"
    ],
    "version": "1.2.0",
    "mb": 7.8,
    "native": true,
    "vt": [
      0,
      70,
      "2026-12-28"
    ],
    "summary": {
      "en": "Puts the destination you pick in Companion on the in-game GPS.",
      "pl": "Cel wybrany w Companion trafia na GPS w grze."
    },
    "description": {
      "en": "Pick a place on your phone and the marker appears on the GPS in your truck. It works in singleplayer and multiplayer, as long as you’re in the driver’s seat.\n\nWhile you use the map on your phone, the mod asks the game to ignore the gamepad, so you don’t steer by accident.",
      "pl": "Wybierz miejsce na telefonie, a znacznik pojawi się na GPS w ciężarówce. Działa w grze solo i wieloosobowej, gdy siedzisz za kierownicą.\n\nGdy używasz mapy na telefonie, mod prosi grę o ignorowanie pada, żebyś nie skręcił przypadkiem."
    },
    "changes": {
      "en": [
        "Sets your personal waypoint on the map",
        "Reads the position of your vehicle",
        "Turns off gamepad input while you use the phone"
      ],
      "pl": [
        "Ustawia Twój znacznik na mapie",
        "Odczytuje położenie pojazdu",
        "Wyłącza pada, gdy używasz telefonu"
      ]
    },
    "shots": [
      {
        "image": "gps-dash",
        "caption": {
          "en": "Your route on the GPS in the dashboard",
          "pl": "Trasa na GPS w desce rozdzielczej"
        }
      },
      {
        "image": "map",
        "caption": {
          "en": "The same marker on the game map",
          "pl": "Ten sam znacznik na mapie gry"
        }
      },
      {
        "image": "phone",
        "caption": {
          "en": "Pick a destination on your phone",
          "pl": "Wybierz cel na telefonie"
        }
      }
    ],
    "versions": [
      {
        "version": "1.2.0",
        "date": "2026-12-27",
        "notes": [
          "Markers appear faster after you change the destination",
          "Fixes a gamepad that stayed off after the phone went to sleep"
        ]
      },
      {
        "version": "1.1.0",
        "date": "2026-11-30",
        "notes": [
          "Works in multiplayer"
        ]
      },
      {
        "version": "1.0.0",
        "date": "2026-11-02",
        "notes": [
          "First version"
        ]
      }
    ]
  },
  "dimmer": {
    "repo": "example-garage/motortown-mods",
    "name": "Dash Dimmer",
    "glyph": "gauge",
    "colors": [
      "#2f7fd8",
      "#173f86"
    ],
    "version": "1.4.0",
    "mb": 1.2,
    "native": false,
    "vt": [
      0,
      70,
      "2026-12-21"
    ],
    "summary": {
      "en": "Dims the dashboard lights when it gets dark.",
      "pl": "Przyciemnia podświetlenie deski po zmroku."
    },
    "description": {
      "en": "Bright gauges make it hard to see the road at night. Dash Dimmer turns them down after sunset and back up in the morning.\n\nYou can set the brightness for each vehicle separately.",
      "pl": "Jasne zegary utrudniają jazdę w nocy. Dash Dimmer przyciemnia je po zachodzie słońca i rozjaśnia rano.\n\nJasność możesz ustawić osobno dla każdego pojazdu."
    },
    "changes": {
      "en": [
        "Changes the brightness of gauges and buttons",
        "Adds a slider to the vehicle menu"
      ],
      "pl": [
        "Zmienia jasność zegarów i przycisków",
        "Dodaje suwak w menu pojazdu"
      ]
    },
    "shots": [
      {
        "image": "night-dim",
        "caption": {
          "en": "With Dash Dimmer",
          "pl": "Z Dash Dimmer"
        }
      },
      {
        "image": "night-bright",
        "caption": {
          "en": "Without it",
          "pl": "Bez niego"
        }
      },
      {
        "image": "slider",
        "caption": {
          "en": "Brightness slider",
          "pl": "Suwak jasności"
        }
      }
    ],
    "versions": [
      {
        "version": "1.4.0",
        "date": "2026-12-21",
        "notes": [
          "Separate brightness for each vehicle",
          "Smoother change at sunset"
        ]
      },
      {
        "version": "1.3.1",
        "date": "2026-12-02",
        "notes": [
          "Fixes flickering in buses"
        ]
      },
      {
        "version": "1.3.0",
        "date": "2026-11-18",
        "notes": [
          "Adds the slider"
        ]
      }
    ]
  },
  "cargo": {
    "repo": "example-garage/motortown-mods",
    "name": "Cargo Checklist",
    "glyph": "clipboard-list",
    "colors": [
      "#ea8a2f",
      "#a84612"
    ],
    "version": "0.9.2",
    "mb": 0.6,
    "native": false,
    "vt": [
      0,
      70,
      "2026-12-19"
    ],
    "summary": {
      "en": "Shows what you’re carrying and where it goes.",
      "pl": "Pokazuje, co wieziesz i dokąd."
    },
    "description": {
      "en": "A small list in the corner of the screen shows each load, its destination and how much time is left.\n\nThe list hides when you’re not carrying anything.",
      "pl": "Mała lista w rogu ekranu pokazuje każdy ładunek, jego cel i pozostały czas.\n\nLista znika, gdy niczego nie wieziesz."
    },
    "changes": {
      "en": [
        "Adds a list to the screen",
        "Reads your current deliveries"
      ],
      "pl": [
        "Dodaje listę na ekranie",
        "Odczytuje Twoje bieżące dostawy"
      ]
    },
    "shots": [
      {
        "image": "cargo",
        "caption": {
          "en": "The list during a delivery",
          "pl": "Lista podczas dostawy"
        }
      },
      {
        "image": "map",
        "caption": {
          "en": "Delivery points on the map",
          "pl": "Miejsca dostaw na mapie"
        }
      }
    ],
    "versions": [
      {
        "version": "0.9.2",
        "date": "2026-12-19",
        "notes": [
          "Shows the remaining time"
        ]
      },
      {
        "version": "0.9.0",
        "date": "2026-12-05",
        "notes": [
          "First public version"
        ]
      }
    ]
  },
  "pace": {
    "repo": "example-rally/co-driver",
    "name": "Pace Notes",
    "glyph": "flag",
    "colors": [
      "#d63f5c",
      "#7d1a3a"
    ],
    "version": "2.0.1",
    "mb": 3.4,
    "native": false,
    "vt": [
      0,
      69,
      "2026-12-15"
    ],
    "summary": {
      "en": "Warns you about the next corner, like a rally co-driver.",
      "pl": "Uprzedza o następnym zakręcie jak pilot rajdowy."
    },
    "description": {
      "en": "Arrows show how sharp the next corner is before you can see it.",
      "pl": "Strzałki pokazują, jak ostry jest następny zakręt, zanim go zobaczysz."
    },
    "changes": {
      "en": [
        "Adds corner arrows to the screen",
        "Reads the position of your vehicle"
      ],
      "pl": [
        "Dodaje strzałki na ekranie",
        "Odczytuje położenie pojazdu"
      ]
    },
    "shots": [
      {
        "image": "pace",
        "caption": {
          "en": "A sharp right in 120 metres",
          "pl": "Ostry prawy za 120 metrów"
        }
      },
      {
        "image": "map",
        "caption": {
          "en": "Corners along the route",
          "pl": "Zakręty na trasie"
        }
      }
    ],
    "versions": [
      {
        "version": "2.0.1",
        "date": "2026-12-15",
        "notes": [
          "Earlier warnings at high speed"
        ]
      },
      {
        "version": "2.0.0",
        "date": "2026-12-01",
        "notes": [
          "New arrows"
        ]
      }
    ]
  }
} as const;
