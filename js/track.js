"use strict";

/* ==========================================================
   TRACK.JS – Ghost Lap mapa, kalendář jízd, souboj aut,
   level řidiče a live session (stopky)
   ========================================================== */

const SVG_NS = "http://www.w3.org/2000/svg";

// 5 vymyšlených tvarů tratí v souřadnicích 800 × 480 (SVG path)
const TRACK_SHAPES = [
  "M 300 440 L 200 440 C 110 440 60 380 95 300 L 190 130 C 220 85 290 80 320 125 L 370 200 C 395 238 445 238 470 200 L 560 85 C 595 42 670 50 700 100 C 730 150 715 205 660 225 L 590 250 C 545 266 545 320 590 335 L 680 365 C 735 385 725 440 670 440 Z",
  "M 400 430 L 200 430 C 90 430 60 330 110 260 L 200 140 C 250 70 330 60 400 80 L 600 140 C 700 170 740 250 700 330 C 670 390 600 430 520 430 Z",
  "M 420 440 L 180 440 C 80 440 50 360 90 300 C 130 240 220 250 260 200 C 300 150 240 90 300 60 C 370 25 450 70 470 130 C 490 190 560 200 620 160 C 690 115 760 160 750 250 C 740 340 680 360 640 380 C 600 400 560 440 420 440 Z",
  "M 380 440 L 160 440 C 70 440 40 350 100 290 L 300 90 C 350 40 430 50 460 110 L 520 230 C 540 270 590 280 630 250 L 680 210 C 730 175 770 230 750 280 L 710 380 C 690 425 650 440 600 440 Z",
  "M 300 440 L 150 440 C 70 440 50 370 90 330 L 260 170 C 290 140 290 105 250 98 L 160 90 C 100 80 110 22 180 24 L 640 34 C 720 38 750 110 700 150 L 560 260 C 520 290 540 330 590 330 L 680 330 C 750 330 760 440 680 440 Z"
];

// Známé tratě mají pevný tvar (klíč = název bez diakritiky, malými písmeny)
const KNOWN_TRACKS = { "sosnova": 0, "autodrom most": 1, "most": 1, "brno": 2 };

// Barvy aut na mapě (podle pořadí auta v garáži)
const CAR_COLORS = ["#F3F3EF", "#7A83FF", "#FF5A1F", "#C4C7FF", "#9C9CA6"];

// Level řidiče podle celkových minut na trati
const LEVELS = [[0, "Rookie"], [120, "Street"], [300, "Semi-pro"], [600, "Pro"], [1200, "Legenda"]];

let sessionTimer = null;

function svgEl(tag, attributes = {}) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

// Neznámá trať dostane tvar podle součtu kódů písmen svého názvu – vždy stejný
function shapeFor(name) {
  const key = normalized(name);
  if (Object.hasOwn(KNOWN_TRACKS, key)) return TRACK_SHAPES[KNOWN_TRACKS[key]];
  const total = [...key].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return TRACK_SHAPES[total % TRACK_SHAPES.length];
}

function carColor(carId) {
  return CAR_COLORS[Math.max(0, db.cars.findIndex(car => car.id === carId)) % CAR_COLORS.length];
}

/* ==========================================================
   GHOST LAP – každá jízda je „duch“, který jezdí po trati
   úhel natočení = hodnocení, doba kola = délka jízdy
   ========================================================== */

function trackList() {
  const counts = new Map();
  for (const ride of db.rides) counts.set(ride.track, (counts.get(ride.track) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

function renderTrack() {
  const tracks = trackList();
  if (!tracks.some(([name]) => name === state.track)) state.track = tracks[0]?.[0] ?? "";

  const rides = db.rides.filter(ride => ride.track === state.track).sort((a, b) => b.rating - a.rating);
  const d = shapeFor(state.track || "Sosnová");

  $("#track-name").textContent = state.track || "Prázdná trať";
  $("#track-chips").replaceChildren(...tracks.map(([name, count]) => {
    const chip = makeButton(`${name} ${count}`, "chip", () => {
      state.track = name;
      state.ghost = null;
      renderTrack();
    });
    chip.setAttribute("aria-pressed", String(name === state.track));
    return chip;
  }));

  $("#ghost-list").replaceChildren(...(rides.length ? rides.map(ghostRow) : [
    el("p", "muted", "Zatím tu nejezdil žádný duch. Přidej jízdu a objeví se na trati.")
  ]));

  // Vrstvy tratě odspodu: stín + obrubník, modré pruhy, asfalt, guma, nejlepší stopa
  const svg = svgEl("svg", { viewBox: "0 0 800 480", class: "track-svg", role: "img" });
  svg.setAttribute("aria-label", `Mapa tratě ${state.track || ""}, jízd: ${rides.length}`);

  const shadow = svgEl("filter", { id: "track-shadow", x: "-20%", y: "-20%", width: "140%", height: "160%" });
  shadow.append(svgEl("feDropShadow", { dx: 14, dy: 22, stdDeviation: 9, "flood-color": "#000", "flood-opacity": 0.85 }));
  const smoke = svgEl("filter", { id: "smoke", x: "-100%", y: "-100%", width: "300%", height: "300%" });
  smoke.append(svgEl("feGaussianBlur", { stdDeviation: 5 }));
  const defs = svgEl("defs");
  defs.append(shadow, smoke);

  const layer = attributes => svgEl("path", { d, fill: "none", "stroke-linejoin": "round", ...attributes });
  const asphalt = layer({ class: "asphalt", "stroke-width": 38 });
  const [, startX, startY] = d.match(/M (\d+) (\d+)/);

  svg.append(
    defs,
    layer({ class: "kerb", "stroke-width": 46, filter: "url(#track-shadow)" }),
    layer({ class: "kerb-blue", "stroke-width": 46, "stroke-dasharray": "12 12" }),
    asphalt,
    layer({ class: "rubber", "stroke-width": 2, "stroke-dasharray": "6 14", transform: "translate(5 3)" }),
    layer({ class: "best-line", "stroke-width": 2, pathLength: 1 }),
    svgEl("rect", { class: "start-line", x: startX - 4, y: startY - 22, width: 8, height: 44 })
  );

  $("#track-stage").replaceChildren(svg); // musí být v DOM kvůli getPointAtLength
  rides.forEach((ride, index) => svg.append(ghost(ride, index, d, asphalt)));
}

function ghost(ride, index, d, path) {
  const dimmed = state.ghost && state.ghost !== ride.id;
  const group = svgEl("g", { class: "ghost", opacity: dimmed ? 0.15 : 1 });
  const body = svgEl("g", { transform: `rotate(${ride.rating * 4})` });
  const title = svgEl("title");

  title.textContent = `${carName(ride.carId)} · ${formatDate(ride.date)} · ${ride.rating}/10`;
  body.append(
    svgEl("ellipse", { cx: -24, cy: 0, rx: 18, ry: 10, fill: "#F3F3EF", opacity: 0.25, filter: "url(#smoke)" }),
    svgEl("rect", { x: -13, y: -6, width: 26, height: 12, rx: 4, fill: carColor(ride.carId) })
  );
  group.append(title, body);
  group.addEventListener("click", () => selectGhost(ride.id));

  if (REDUCED_MOTION) {
    // Bez animací: duchy jen rozestavíme po trati
    const point = path.getPointAtLength(path.getTotalLength() * ((index * 0.27) % 1));
    group.setAttribute("transform", `translate(${point.x} ${point.y})`);
  } else {
    group.append(svgEl("animateMotion", {
      path: d,
      dur: `${Math.min(30, 5 + ride.minutes / 15)}s`,
      begin: `-${index * 2.7}s`,
      repeatCount: "indefinite",
      rotate: "auto"
    }));
  }

  return group;
}

function ghostRow(ride) {
  const row = makeButton("", "ghost-row", () => selectGhost(ride.id));
  const swatch = el("span", "swatch");
  const text = el("span", "ghost-text");

  swatch.style.background = carColor(ride.carId);
  text.append(el("strong", "", carName(ride.carId)), el("span", "mono muted", `${formatDate(ride.date)} · ${ride.minutes} min · ${ride.rating}/10`));
  row.append(swatch, text, el("span", "mono angle", `${ride.rating * 4}°`));
  row.setAttribute("aria-pressed", String(state.ghost === ride.id));
  return row;
}

function selectGhost(id) {
  state.ghost = state.ghost === id ? null : id;
  renderTrack();
}

/* ==========================================================
   KALENDÁŘ – posledních 53 týdnů, sytost podle minut na trati
   ========================================================== */

function renderCalendar() {
  const minutesByDay = new Map();
  for (const ride of db.rides) minutesByDay.set(ride.date, (minutesByDay.get(ride.date) || 0) + ride.minutes);

  const day = new Date();
  const weekday = (day.getDay() + 6) % 7; // pondělí = 0
  day.setDate(day.getDate() - 52 * 7 - weekday);

  const startKey = isoDate(day);
  const cells = [];

  for (let i = 0; i <= 52 * 7 + weekday; i++) {
    const key = isoDate(day);
    const minutes = minutesByDay.get(key) || 0;
    const level = minutes === 0 ? 0 : minutes < 30 ? 1 : minutes < 60 ? 2 : minutes < 120 ? 3 : 4;
    const cell = el("span", `day l${level}`);
    cell.title = `${formatDate(key)}: ${minutes ? duration(minutes) : "bez jízdy"}`;
    cells.push(cell);
    day.setDate(day.getDate() + 1);
  }

  const recent = db.rides.filter(ride => ride.date >= startKey);
  $("#calendar").replaceChildren(...cells);
  $("#calendar").setAttribute("aria-label", `Kalendář jízd: ${recent.length} jízd za posledních 12 měsíců`);
  $("#calendar-summary").textContent = `${recent.length} jízd · ${duration(sum(recent, "minutes"))} za 12 měsíců`;
  $(".calendar-scroll").scrollLeft = 1e6; // na úzké obrazovce ukaž nejnovější týdny
}

/* ==========================================================
   SOUBOJ DVOU AUT
   ========================================================== */

function versusSide(text, value, max, wins) {
  const side = el("div", wins ? "vs-side win" : "vs-side");
  const bar = el("i");
  bar.style.setProperty("--p", max ? (value / max) * 100 : 0);
  side.append(el("span", "mono", text), bar);
  return side;
}

function renderVersus() {
  const section = $("#versus-section");
  section.hidden = state.view !== "cars" || db.cars.length < 2;
  if (section.hidden) return;

  const ids = db.cars.map(car => car.id);
  if (!ids.includes(state.vs[0])) state.vs[0] = ids[0];
  if (!ids.includes(state.vs[1]) || state.vs[1] === state.vs[0]) state.vs[1] = ids.find(id => id !== state.vs[0]);

  ["#vs-a", "#vs-b"].forEach((selector, side) => {
    $(selector).replaceChildren(...db.cars.map(car => makeOption(car.id, car.name)));
    $(selector).value = state.vs[side];
  });

  const [a, b] = state.vs.map(carStats);
  const rows = [
    ["power", "Výkon", value => `${value} HP`],
    ["rating", "Ø hodnocení", value => value === null ? "–" : decimal(value)],
    ["minutes", "Čas na trati", duration],
    ["cost", "Tuning", value => MONEY.format(value)]
  ];

  $("#vs-rows").replaceChildren(...rows.map(([key, label, format]) => {
    const max = Math.max(a[key], b[key]);
    const row = el("div", "vs-row");
    row.append(
      versusSide(format(a[key]), a[key], max, a[key] > b[key]),
      el("span", "mono muted", label),
      versusSide(format(b[key]), b[key], max, b[key] > a[key])
    );
    return row;
  }));
}

/* ==========================================================
   LEVEL ŘIDIČE
   ========================================================== */

function renderLevel(minutes) {
  const index = LEVELS.findLastIndex(([min]) => minutes >= min);
  const [min, name] = LEVELS[index];
  const next = LEVELS[index + 1];

  $("#level-name").textContent = name;
  $("#level-next").textContent = next ? `${minutes} / ${next[0]} min → ${next[1]}` : "Nejvyšší level";
  $("#level-bar").style.setProperty("--p", next ? ((minutes - min) / (next[0] - min)) * 100 : 100);
}

/* ==========================================================
   LIVE SESSION – stopky; začátek se ukládá, takže přežijí i F5
   ========================================================== */

function sessionStart() {
  return Number(localStorage.getItem(SESSION_KEY)) || 0;
}

function clock(ms) {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const mmss = `${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return hours ? `${hours}:${mmss}` : mmss;
}

function renderSession() {
  const start = sessionStart();
  const update = () => { $("#session-clock").textContent = start ? clock(Date.now() - start) : "00:00"; };

  $("#session-button").classList.toggle("running", Boolean(start));
  $("#session-label").textContent = start ? "Stop" : "Session";
  clearInterval(sessionTimer);
  update();
  if (start) sessionTimer = setInterval(update, 1000);
}

function toggleSession() {
  const start = sessionStart();

  if (!start) {
    if (!db.cars.length) return toast("Nejdřív přidej do garáže auto.", "error");
    localStorage.setItem(SESSION_KEY, String(Date.now()));
    renderSession();
    toast("Session běží. Po dojetí klikni na Stop a jízda se předvyplní.");
    return;
  }

  localStorage.removeItem(SESSION_KEY);
  renderSession();

  // Délka session se předvyplní do formuláře nové jízdy
  const minutes = Math.min(1440, Math.max(1, Math.round((Date.now() - start) / 60000)));
  openEditor("rides", null, { minutes, date: today() });
}
