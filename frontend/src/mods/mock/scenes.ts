// Pictures of the mock: drawn here, taken from the reviewed prototype, so nothing is downloaded.
let gid = 0;
export function scene(k: string): string {
  const g = "g" + ++gid,
    night = k.startsWith("night") || k === "slider",
    dusk = k === "cargo";
  if (k === "map" || k === "phone") {
    const land = `<rect width="640" height="360" fill="#bfe0ea"/><path d="M-10 40C90-20 190 30 300 10s240-30 360 40v260c-90 60-200 20-300 40S90 370-10 320z" fill="#e6ecd9"/><path d="M80 90c60-40 130-20 160 30s-40 100-100 90-120-80-60-120zM420 180c50-30 120 0 130 50s-60 70-110 50-70-70-20-100z" fill="#cfdfb9"/><g fill="none" stroke-linecap="round"><path d="M-10 250C120 230 170 300 290 250S470 90 650 120M200-10c10 90 60 130 90 260M430 370c-10-80-30-120 20-215" stroke="#c4ccd6" stroke-width="15"/><path d="M-10 250C120 230 170 300 290 250S470 90 650 120M200-10c10 90 60 130 90 260M430 370c-10-80-30-120 20-215" stroke="#fff" stroke-width="11"/><path d="M60 243c80-2 140 45 230 7S420 130 520 114" stroke="#6140d5" stroke-width="9"/></g><circle cx="60" cy="243" r="13" fill="#6140d5" stroke="#fff" stroke-width="4"/><path d="M520 112c-22-26-30-36-30-50a30 30 0 0 1 60 0c0 14-8 24-30 50z" fill="#d6394f" stroke="#fff" stroke-width="4"/><circle cx="520" cy="62" r="10" fill="#fff"/><g fill="#ee9e33" stroke="#fff" stroke-width="3"><circle cx="205" cy="60" r="11"/><circle cx="432" cy="300" r="11"/><circle cx="330" cy="170" r="11"/></g>`;
    if (k === "map")
      return svg(
        land +
          `<rect x="18" y="18" width="150" height="50" rx="12" fill="#fff"/><path d="M34 36h78M34 51h48" stroke="#56627a" stroke-width="6" stroke-linecap="round"/>`,
      );
    return svg(
      `<defs><linearGradient id="${g}" x2="1" y2="1"><stop stop-color="#6d51dd"/><stop offset="1" stop-color="#2c1b83"/></linearGradient><clipPath id="${g}c"><rect x="238" y="28" width="164" height="306" rx="17"/></clipPath></defs><rect width="640" height="360" fill="url(#${g})"/><circle cx="120" cy="60" r="150" fill="#fff" opacity=".06"/><circle cx="560" cy="330" r="190" fill="#fff" opacity=".06"/><rect x="229" y="16" width="182" height="350" rx="26" fill="#10172a"/><g clip-path="url(#${g}c)"><svg x="100" y="28" width="545" height="306" viewBox="0 0 640 360">${land}</svg><rect x="250" y="250" width="140" height="70" rx="13" fill="#fff"/><path d="M263 268h76M263 282h44" stroke="#56627a" stroke-width="6" stroke-linecap="round"/><rect x="262" y="293" width="116" height="18" rx="8" fill="#6140d5"/></g>`,
    );
  }
  const sky = night
      ? ["#0a1230", "#2a3566"]
      : dusk
        ? ["#4b3f86", "#f3a06b"]
        : ["#69b4e8", "#d9eefa"],
    hill = night ? "#111a38" : dusk ? "#4d3b62" : "#6f9f7c",
    hill2 = night ? "#0c142c" : dusk ? "#3a2c4d" : "#4f845f",
    road = night ? "#1b2136" : dusk ? "#4b4657" : "#69707c";
  const glow = k === "night-bright" ? "#fff3c4" : night ? "#8a6a34" : "#f5f7ff",
    go = k === "night-bright" ? 1 : night ? 0.75 : 0.9;
  const gauge = (x: number, r: number, a: string) =>
    `<circle cx="${x}" cy="306" r="${r}" fill="#0a0f1c" stroke="${glow}" stroke-opacity="${go}" stroke-width="3"/><circle cx="${x}" cy="306" r="${r - 8}" fill="none" stroke="${glow}" stroke-opacity="${go}" stroke-width="5" stroke-dasharray="2 7"/><path d="M${x} 306l${a}" stroke="#ff5b4d" stroke-width="3" stroke-linecap="round"/>`;
  let s = `<defs><linearGradient id="${g}" x2="0" y2="1"><stop stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient><radialGradient id="${g}r"><stop stop-color="#fff2b8" stop-opacity=".8"/><stop offset="1" stop-color="#fff2b8" stop-opacity="0"/></radialGradient></defs><rect width="640" height="360" fill="url(#${g})"/>`;
  if (night)
    s +=
      '<g fill="#dfe6ff"><circle cx="70" cy="40" r="1.6"/><circle cx="160" cy="75" r="1.2"/><circle cx="250" cy="28" r="1.8"/><circle cx="400" cy="55" r="1.3"/><circle cx="590" cy="85" r="1.4"/><circle cx="330" cy="82" r="1"/><circle cx="500" cy="46" r="20" fill="#f3efd8"/></g>';
  else if (dusk) s += '<circle cx="420" cy="150" r="30" fill="#ffd9a0"/>';
  else
    s +=
      '<g fill="#fff" opacity=".85"><path d="M90 74a18 18 0 0 1 34-7 15 15 0 0 1 27 7zM440 50a22 22 0 0 1 41-9 18 18 0 0 1 33 9z"/></g>';
  s += `<path d="M0 172l80-52 70 38 92-78 84 66 72-40 96 52 60-30 86 44v70H0z" fill="${hill}"/><path d="M0 190c120-34 210-8 320-10s210-24 320 8v90H0z" fill="${hill2}"/>`;
  const bend =
    k === "pace"
      ? "M150 360C250 270 300 235 372 222c40-8 90-14 150-14v-10c-80 0-160 2-212 14-60 16-170 60-310 148z"
      : "M110 360L306 190h28l196 170z";
  s +=
    `<path d="${bend}" fill="${road}"/>` +
    (k === "pace"
      ? ""
      : `<path d="M320 194v10m0 12v16m0 16v26" stroke="${night ? "#c9c48a" : "#fff"}" stroke-width="5"/>`);
  if (night)
    s += `<ellipse cx="320" cy="245" rx="210" ry="58" fill="url(#${g}r)" opacity="${k === "night-bright" ? 0.25 : 0.6}"/>`;
  // cockpit
  s +=
    `<path d="M0 276c140-26 500-26 640 0v84H0z" fill="${night ? "#0b101f" : "#232b3b"}"/><path d="M0 276c140-26 500-26 640 0" fill="none" stroke="${night ? "#26304d" : "#46526a"}" stroke-width="4"/>` +
    gauge(170, 38, "-16 -17") +
    gauge(256, 30, "10 -16");
  s += `<path d="M96 372a118 118 0 0 1 236 0" fill="none" stroke="${night ? "#1a2238" : "#10151f"}" stroke-width="15"/>`;
  if (k === "night-bright")
    s += `<ellipse cx="215" cy="300" rx="190" ry="90" fill="url(#${g}r)" opacity=".75"/>`;
  const scr = k === "gps-dash" ? 1.5 : 1;
  s += `<g transform="translate(${k === "gps-dash" ? 378 : 404} ${k === "gps-dash" ? 208 : 272}) scale(${scr})"><rect width="122" height="74" rx="8" fill="#0a0f1c"/><rect x="5" y="5" width="112" height="64" rx="4" fill="${night ? (k === "night-bright" ? "#d8e8ee" : "#22334a") : "#dcebe4"}"/><path d="M12 60c26-2 24-28 48-28s22-12 42-14" fill="none" stroke="#6140d5" stroke-width="5" stroke-linecap="round"/><circle cx="102" cy="18" r="6" fill="#d6394f" stroke="#fff" stroke-width="2"/><path d="M14 66l6-13 6 13-6-3z" fill="#6140d5" stroke="#fff" stroke-width="1.5"/></g>`;
  const bar = (x: number, y: number, w: number, c = "#aab6d0") =>
    `<rect x="${x}" y="${y}" width="${w}" height="8" rx="4" fill="${c}"/>`;
  if (k === "cargo")
    s +=
      `<rect x="424" y="22" width="196" height="152" rx="14" fill="#121a2ee6"/>${bar(442, 40, 92, "#fff")}` +
      [0, 1, 2]
        .map(
          (n) =>
            `<g transform="translate(0 ${n * 36})"><rect x="442" y="64" width="22" height="22" rx="6" fill="${n ? "#31405f" : "#23a67f"}"/>${n ? "" : '<path d="M447 75l4 4 8-8" stroke="#fff" stroke-width="3" fill="none"/>'}${bar(474, 66, [96, 76, 108][n], "#dfe6f7")}${bar(474, 80, [56, 64, 48][n], "#8795b5")}</g>`,
        )
        .join("");
  if (k === "slider")
    s += `<rect x="180" y="62" width="280" height="116" rx="16" fill="#121a2ef2" stroke="#3a4a70"/>${bar(202, 86, 130, "#fff")}<rect x="202" y="122" width="236" height="8" rx="4" fill="#33415f"/><rect x="202" y="122" width="88" height="8" rx="4" fill="#8f76f5"/><circle cx="290" cy="126" r="12" fill="#fff"/>${bar(202, 152, 60)}`;
  if (k === "pace")
    s += `<rect x="254" y="30" width="132" height="116" rx="18" fill="#121a2ee6"/><path d="M296 126V92a20 20 0 0 1 20-20h26" stroke="#ffce4a" stroke-width="13" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M334 50l26 22-26 22z" fill="#ffce4a"/>`;
  return svg(s);
}
const svg = (b: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${b}</svg>`;
