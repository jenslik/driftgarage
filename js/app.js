"use strict";

/* ==========================================================
   APP.JS – stav aplikace, navigace, akce a události
   ========================================================== */

const state = {
  view: "cars",     // aktuální sekce
  carId: null,      // vybrané auto (detail), nebo null
  filter: "",       // aktivní „chip“ filtru
  sortKey: "name",
  sortDir: 1,       // 1 = vzestupně, -1 = sestupně
  editing: null,    // { type, id, isNew } otevřeného formuláře
  flash: null,      // ID záznamu, který se po uložení krátce rozsvítí
  track: "",        // trať zobrazená na mapě
  ghost: null,      // zvýrazněná jízda na mapě
  vs: [null, null]  // dvě auta v souboji
};

// Číslo sekce v nadpisu: [02] — Trať
const SECTION_NUMBERS = { cars: "01", track: "02", rides: "03", mods: "04", tyres: "05", data: "06" };

/* ==========================================================
   NAVIGACE přes adresu (#rides/ID-auta) – po F5 zůstane stejný pohled
   ========================================================== */

function navigate(view, carId = null) {
  const hash = `#${carId ? `${view}/${carId}` : view}`;
  if (location.hash === hash) route();
  else location.hash = hash;
}

function route() {
  const [name, id] = location.hash.slice(1).split("/");
  const previous = state.view;

  state.view = Object.hasOwn(TITLES, name) ? name : "cars";
  state.carId = ["rides", "mods", "tyres"].includes(state.view) && db.cars.some(car => car.id === id) ? id : null;
  state.filter = "";
  state.sortKey = SORTS[state.view]?.[0][0];
  state.sortDir = defaultDir(state.sortKey);
  $("#search").value = "";

  if (previous !== state.view) window.scrollTo(0, 0);
  render();
}

// Texty řadíme A→Z, čísla a data od největšího
function defaultDir(key) {
  return ["name", "track", "category"].includes(key) ? 1 : -1;
}

function setSort(key, dir) {
  state.sortKey = key;
  state.sortDir = dir;
  renderSortControls();
  renderRecords();
}

// Co přidá tlačítko „+“ v aktuální sekci (na trati se přidává jízda)
function addType() {
  return state.view === "track" ? "rides" : state.view;
}

function render() {
  // Vybrané auto mezitím zmizelo (smazání, import) → zpět do garáže
  if (state.carId && !db.cars.some(car => car.id === state.carId)) return navigate("cars");

  const view = state.view;
  const isList = TYPES.includes(view);

  document.title = `${TITLES[view]} | DriftGarage`;
  $("#home").hidden = view !== "cars";
  $("#page-head").hidden = view === "cars";
  $("#page-number").textContent = `[${SECTION_NUMBERS[view]}] — ${state.carId ? carName(state.carId) : "Celá garáž"}`;
  $("#page-title").textContent = TITLES[view];
  $("#track-section").hidden = view !== "track";
  $("#calendar-section").hidden = view !== "rides";
  $("#records-section").hidden = !isList;
  $("#records-section").classList.toggle("blue-block", view === "cars");
  $("#records-title").textContent = view === "cars" ? "Auta v garáži" : TITLES[view];
  $("#data-section").hidden = view !== "data";
  $("#add-button").hidden = view === "data";
  $("#add-label").textContent = `Přidat ${ENTITY[addType()] ?? ""}`;

  document.querySelectorAll("[data-view]").forEach(link => {
    if (link.dataset.view === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });

  if (view === "cars") renderTelemetry();
  if (view === "track") renderTrack();
  if (view === "rides") renderCalendar();
  renderDetail();
  renderVersus();

  if (isList) {
    renderChips();
    renderSortControls();
    renderRecords();
  }

  state.flash = null;
}

/* ==========================================================
   ULOŽENÍ, MAZÁNÍ, VRÁCENÍ ZPĚT
   ========================================================== */

// Uloží změnu a nabídne tlačítko „Vrátit zpět“ (vrátí předchozí verzi dat)
function saveWithUndo(next, message) {
  const before = db;
  if (!saveDatabase(next)) return false;

  render();
  toast(message, "ok", {
    label: "Vrátit zpět",
    run: () => {
      if (saveDatabase(before)) {
        render();
        toast("Změna byla vrácena.");
      }
    }
  });

  return true;
}

function saveRecord(event) {
  event.preventDefault();

  const { type, id, isNew } = state.editing;
  const record = readForm();
  const errors = validateRecord(type, record, db);
  const count = Object.keys(errors).length;

  SCHEMAS[type].forEach(field => showFieldError(field.key, errors[field.key]));

  if (count) {
    $("#form-error").textContent = `Záznam nebyl uložen – oprav označená pole (${count}).`;
    $("#form-error").hidden = false;
    $("[aria-invalid='true']").focus();
    if (!REDUCED_MOTION) {
      $("#editor").animate([{ translate: "0" }, { translate: "-10px" }, { translate: "10px" }, { translate: "0" }], 300);
    }
    return;
  }

  const next = structuredClone(db);
  if (isNew) next[type].push(record);
  else next[type][next[type].findIndex(item => item.id === id)] = record;

  if (!saveDatabase(next)) return;

  state.editing = null;
  state.flash = record.id;
  if (type === "rides") state.track = record.track; // na mapě ukaž trať nové jízdy
  $("#editor").close();
  render();
  toast(isNew && type === "rides" ? "Jízda uložena – duch už je na trati." : isNew ? "Záznam uložen." : "Změny byly uloženy.");
}

async function deleteRecord(type, id) {
  const record = db[type].find(item => item.id === id);
  if (!record) return;

  let message = `Záznam „${record.name || record.track}“ bude odstraněn.`;

  if (type === "cars") {
    const related = ["rides", "mods", "tyres"].reduce((total, key) => total + forCar(db[key], id).length, 0);
    message = `Auto „${record.name}“ bude odstraněno i se ${related} souvisejícími záznamy (jízdy, úpravy, pneumatiky).`;
  }

  if (!await askConfirmation("Smazat záznam?", message, "Ano, smazat")) return;

  const next = structuredClone(db);
  next[type] = next[type].filter(item => item.id !== id);

  // Kaskádové mazání: s autem zmizí i jeho jízdy, úpravy a pneumatiky
  if (type === "cars") {
    for (const key of ["rides", "mods", "tyres"]) next[key] = next[key].filter(item => item.carId !== id);
  }

  saveWithUndo(next, "Záznam byl smazán.");
}

/* ==========================================================
   UDÁLOSTI
   ========================================================== */

window.addEventListener("hashchange", route);

$("#search").addEventListener("input", renderRecords);
$("#sort").addEventListener("change", event => setSort(event.target.value, defaultDir(event.target.value)));
$("#add-button").addEventListener("click", () => openEditor(addType()));
$("#session-button").addEventListener("click", toggleSession);
$("#hiw-add").addEventListener("click", () => openEditor("cars"));
$("#hero-scroll").addEventListener("click", () => $("#records-section").scrollIntoView({ behavior: REDUCED_MOTION ? "auto" : "smooth" }));

["#vs-a", "#vs-b"].forEach((selector, side) => $(selector).addEventListener("change", event => {
  state.vs[side] = event.target.value;
  renderVersus();
}));

$("#record-form").addEventListener("submit", saveRecord);
for (const type of ["input", "focusout"]) $("#record-form").addEventListener(type, liveValidate);
for (const id of ["#cancel-editor", "#close-editor"]) $(id).addEventListener("click", () => $("#editor").close());

$("#export-button").addEventListener("click", exportCSV);
$("#import-button").addEventListener("click", importDatabase);
$("#clear-button").addEventListener("click", clearDatabase);
$("#csv-file").addEventListener("change", event => inspectImport(event.target.files[0]));

// Přetažení CSV souboru myší na importní zónu
for (const type of ["dragover", "dragleave", "drop"]) {
  $("#dropzone").addEventListener(type, event => {
    event.preventDefault(); // jinak by prohlížeč soubor otevřel
    $("#dropzone").classList.toggle("dragging", type === "dragover");
    if (type === "drop") inspectImport(event.dataTransfer.files[0]);
  });
}

// Klávesové zkratky: N = nový záznam, / = hledání
document.addEventListener("keydown", event => {
  const typing = event.target.closest("input, textarea, select");
  if (typing || event.ctrlKey || event.metaKey || event.altKey || $("dialog[open]")) return;

  if (event.key === "/" && TYPES.includes(state.view)) {
    event.preventDefault();
    $("#search").focus();
  } else if (event.key.toLowerCase() === "n" && state.view !== "data") {
    event.preventDefault();
    openEditor(addType());
  }
});

/* ==========================================================
   START
   ========================================================== */

try {
  db = loadDatabase();
} catch (error) {
  toast(error.message, "error");
}

renderSession();
route();
