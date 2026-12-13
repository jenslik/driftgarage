"use strict";

/* ==========================================================
   UI.JS – vykreslování: telemetrie, karty, tabulky, formulář, oznámení
   Uživatelský text vkládáme VŽDY přes textContent (ochrana proti XSS).
   ========================================================== */

const $ = selector => document.querySelector(selector);
const REDUCED_MOTION = matchMedia("(prefers-reduced-motion: reduce)").matches;

function el(tag, className = "", text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = String(text);
  return element;
}

function makeButton(text, className, onClick) {
  const button = el("button", className, text);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

function makeOption(value, text) {
  const option = el("option", "", text);
  option.value = value;
  return option;
}

// Stav pneumatik: pod 30 % varování (oranžová), pod 65 % pozor (bílá), jinak OK (modrá)
function tyreState(percent) {
  return percent < 30 ? "low" : percent < 65 ? "mid" : "ok";
}

/* ==========================================================
   OZNÁMENÍ (toast) A POTVRZENÍ
   ========================================================== */

function toast(message, kind = "ok", action = null) {
  const item = el("div", `toast ${kind}`, message);
  const life = kind === "error" ? 9000 : 6000;
  item.style.setProperty("--life", `${life}ms`);

  if (action) {
    item.append(makeButton(action.label, "toast-action", () => {
      item.remove();
      action.run();
    }));
  }

  $("#toasts").append(item);
  setTimeout(() => item.remove(), life);
}

function askConfirmation(title, message, actionLabel) {
  const dialog = $("#confirmation");
  $("#confirm-title").textContent = title;
  $("#confirm-message").textContent = message;
  $("#confirm-button").textContent = actionLabel;
  dialog.returnValue = "cancel";
  dialog.showModal();

  return new Promise(resolve => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes"), { once: true });
  });
}

/* ==========================================================
   TELEMETRIE – velká čísla v modrém bloku
   ========================================================== */

// Plynule „napočítá“ číslo od předchozí hodnoty k nové
function countUp(element, target, format) {
  const start = Number(element.dataset.value) || 0;
  element.dataset.value = target;

  if (REDUCED_MOTION || start === target) {
    element.textContent = format(target);
    return;
  }

  const begin = performance.now();

  function frame(now) {
    const progress = Math.min(1, (now - begin) / 900);
    const eased = 1 - (1 - progress) ** 3;
    element.textContent = format(start + (target - start) * eased);
    if (progress < 1) requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

function renderTelemetry() {
  const minutes = sum(db.rides, "minutes");
  const twoDigits = value => String(Math.round(value)).padStart(2, "0");

  countUp($("#stat-cars"), db.cars.length, twoDigits);
  countUp($("#stat-rides"), db.rides.length, twoDigits);
  countUp($("#stat-time"), minutes, value => hoursMinutes(Math.round(value)));
  countUp($("#stat-cost"), sum(db.mods, "cost"), value => NUMBER.format(value));
  renderLevel(minutes);
}

/* ==========================================================
   AUTA: karta, detail
   ========================================================== */

function carPhoto(car) {
  const box = el("div", "car-photo");

  if (car.image) {
    const image = el("img");
    image.alt = `Fotografie: ${car.name}`;
    image.loading = "lazy";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", () => image.remove()); // zůstane zástupná grafika
    image.src = car.image;
    box.append(image);
  }

  return box;
}

// Souhrn jednoho auta: hodnocení, jízdy, tuning, stav pneu
function carSummary(car) {
  const { rating, rides } = carStats(car.id);
  const tyres = average(forCar(db.tyres, car.id), "condition");

  return [
    [`${car.power} HP`, ""],
    [rating === null ? "bez jízd" : `${decimal(rating)} / 10`, ""],
    [`${rides}× na trati`, ""],
    [tyres === null ? "pneu –" : `pneu ${Math.round(tyres)} %`, tyres === null ? "" : tyreState(tyres)]
  ];
}

function carCard(car) {
  const card = el("article", "car-card");
  const body = el("div", "car-body");
  const title = el("h3", "car-name");
  const link = el("a", "stretched", car.name);
  const stats = el("p", "car-stats mono");

  link.href = `#rides/${car.id}`;
  title.append(link);

  for (const [text, stateClass] of carSummary(car)) stats.append(el("span", stateClass, text));

  body.append(el("p", "mono muted", `${car.brand} ${car.model} · ${car.year} · ${car.drive}`), title, stats);
  card.append(carPhoto(car), body);
  return card;
}

function addCarTile() {
  const tile = makeButton("", "add-tile", () => openEditor("cars"));
  tile.append(el("span", "add-plus", "+"), el("span", "mono", "Přidat auto"));
  return tile;
}

function renderDetail() {
  const section = $("#car-detail");
  const car = db.cars.find(item => item.id === state.carId);

  section.hidden = !car;
  section.replaceChildren();
  if (!car) return;

  const info = el("div", "detail-info");
  const specs = el("dl", "specs");
  const actions = el("div", "actions");
  const tabs = el("nav", "tabs");
  const back = el("a", "back-link mono", "← Zpět do garáže");
  const stats = carStats(car.id);

  back.href = "#cars";
  tabs.setAttribute("aria-label", "Záznamy vybraného auta");

  for (const [label, value] of [
    ["Výkon", `${car.power} HP`],
    ["Ø hodnocení", stats.rating === null ? "–" : decimal(stats.rating)],
    ["Na trati", hoursMinutes(stats.minutes)],
    ["Tuning", NUMBER.format(stats.cost)]
  ]) {
    const item = el("div");
    item.append(el("dt", "mono muted", label), el("dd", "", value));
    specs.append(item);
  }

  actions.append(
    makeButton("Upravit auto", "btn btn-ghost", () => openEditor("cars", car.id)),
    makeButton("Smazat auto", "btn btn-danger", () => deleteRecord("cars", car.id))
  );

  info.append(
    el("p", "mono muted", `${car.brand} / ${car.model} / ${car.year} / ${car.drive}`),
    el("h2", "detail-name", car.name),
    specs,
    el("p", "muted preserve", car.notes || "Bez poznámky."),
    actions
  );

  for (const type of ["rides", "mods", "tyres"]) {
    const tab = el("a", "tab mono", `${TITLES[type]} · ${forCar(db[type], car.id).length}`);
    tab.href = `#${type}/${car.id}`;
    if (type === state.view) tab.setAttribute("aria-current", "page");
    tabs.append(tab);
  }

  const grid = el("div", "detail-grid");
  grid.append(carPhoto(car), info);
  section.append(back, grid, tabs);
}

function recordActions(type, record) {
  const name = record.name || record.track;
  const box = el("div", "actions");
  const edit = makeButton("Upravit", "btn btn-ghost btn-small", () => openEditor(type, record.id));
  const remove = makeButton("Smazat", "btn btn-danger btn-small", () => deleteRecord(type, record.id));

  edit.setAttribute("aria-label", `Upravit: ${name}`);
  remove.setAttribute("aria-label", `Smazat: ${name}`);
  box.append(edit, remove);
  return box;
}

function tyreCard(tyre) {
  const card = el("article", `tyre-card ${tyreState(tyre.condition)}`);
  const bar = el("i", "bar");

  bar.style.setProperty("--p", tyre.condition);
  bar.setAttribute("aria-hidden", "true");

  card.append(
    el("p", "tyre-value", `${tyre.condition} %`),
    bar,
    el("p", "mono muted", `${carName(tyre.carId)} · ${tyre.tyreType}`),
    el("h3", "", tyre.name),
    el("p", "muted preserve", tyre.notes || "Bez poznámky."),
    recordActions("tyres", tyre)
  );

  return card;
}

/* ==========================================================
   TABULKA (jízdy, úpravy) – řazení klikem na hlavičku
   ========================================================== */

const FORMAT = {
  carId: carName,
  date: formatDate,
  minutes: duration,
  cost: value => MONEY.format(value),
  rating: value => `${value} / 10`
};

function headerCell(key, label) {
  const cell = el("th");
  cell.scope = "col";

  if (!SORTS[state.view].some(([sortKey]) => sortKey === key)) {
    cell.textContent = label;
    return cell;
  }

  const active = state.sortKey === key;
  const arrow = active ? (state.sortDir > 0 ? " ↑" : " ↓") : "";
  cell.append(makeButton(label + arrow, "sort-button", () => setSort(key, active ? -state.sortDir : defaultDir(key))));
  if (active) cell.setAttribute("aria-sort", state.sortDir > 0 ? "ascending" : "descending");
  return cell;
}

function renderTable(records) {
  const wrap = el("div", "table-wrap");
  const table = el("table");
  const head = el("thead");
  const headRow = el("tr");
  const body = el("tbody");

  for (const [key, label] of COLUMNS[state.view]) headRow.append(headerCell(key, label));
  headRow.append(el("th", "", "Akce"));

  records.forEach((record, index) => {
    const row = el("tr");
    row.style.setProperty("--i", index);
    if (record.id === state.flash) row.classList.add("flash");

    for (const [key, label] of COLUMNS[state.view]) {
      const cell = el("td", "", FORMAT[key] ? FORMAT[key](record[key]) : record[key]);
      cell.dataset.label = label; // na mobilu se tabulka mění na karty s popisky
      if ((key === "track" || key === "name") && record.notes) cell.append(el("small", "note", record.notes));
      row.append(cell);
    }

    const actions = el("td");
    actions.append(recordActions(state.view, record));
    row.append(actions);
    body.append(row);
  });

  head.append(headRow);
  table.append(head, body);
  wrap.append(table);
  return wrap;
}

/* ==========================================================
   SEZNAM: filtry, řazení, vyhledávání, prázdný stav
   ========================================================== */

function sortValue(record, key) {
  if (key === "rating" && state.view === "cars") return carStats(record.id).rating ?? -1;
  if (key === "carId") return carName(record.carId);
  return record[key];
}

function visibleRecords() {
  const query = normalized($("#search").value);
  const filterKey = FILTER_FIELDS[state.view];

  return forCar(db[state.view], state.carId)
    .filter(record => !state.filter || record[filterKey] === state.filter)
    .filter(record => {
      const text = SCHEMAS[state.view].map(field => field.key === "carId" ? carName(record.carId) : record[field.key]);
      return normalized(text.join(" ")).includes(query);
    })
    .sort((a, b) => {
      const x = sortValue(a, state.sortKey);
      const y = sortValue(b, state.sortKey);
      const result = typeof x === "number" ? x - y : String(x).localeCompare(String(y), "cs");
      return result * state.sortDir;
    });
}

// Filtr používají „chipy“ i pruhy rozpadu investic
function setFilter(value) {
  state.filter = value;
  renderChips();
  renderRecords();
}

function renderChips() {
  const key = FILTER_FIELDS[state.view];
  const options = SCHEMAS[state.view].find(field => field.key === key).options;
  const records = forCar(db[state.view], state.carId);

  $("#chips").replaceChildren(...["", ...options].map(value => {
    const count = value ? records.filter(record => record[key] === value).length : records.length;
    const chip = makeButton(`${value || "Vše"} ${count}`, "chip", () => setFilter(value));
    chip.setAttribute("aria-pressed", String(state.filter === value));
    return chip;
  }));
}

function renderSortControls() {
  $("#sort").replaceChildren(...SORTS[state.view].map(([key, label]) => makeOption(key, label)));
  $("#sort").value = state.sortKey;
}

// Vodorovný pruh (rozpad investic); šířku řídí CSS přes --p
function meter(label, valueText, percent) {
  const row = el("div", "meter");
  const bar = el("i");
  row.style.setProperty("--p", Math.min(100, percent));
  bar.setAttribute("aria-hidden", "true");
  row.append(el("span", "", label), el("strong", "mono", valueText), bar);
  return row;
}

// Rozpad investic podle kategorie – klik na kategorii ji vyfiltruje
function renderBreakdown() {
  const box = $("#breakdown");
  const mods = forCar(db.mods, state.carId);
  const total = sum(mods, "cost");

  box.replaceChildren();
  box.hidden = state.view !== "mods" || total === 0;
  if (box.hidden) return;

  box.append(el("p", "mono muted wide", "Kam tečou peníze · klikni pro filtr"));

  for (const category of SCHEMAS.mods.find(field => field.key === "category").options) {
    const value = sum(mods.filter(mod => mod.category === category), "cost");
    if (!value) continue;

    const button = makeButton("", "meter-button", () => setFilter(state.filter === category ? "" : category));

    button.setAttribute("aria-pressed", String(state.filter === category));
    button.append(meter(category, `${MONEY.format(value)} · ${Math.round((value / total) * 100)} %`, (value / total) * 100));
    box.append(button);
  }
}

function emptyState(total) {
  const box = el("div", "empty-state");
  const needsCar = state.view !== "cars" && !db.cars.length;

  box.append(
    el("p", "empty-mark", total ? "0" : "00"),
    el("h3", "", total ? "Nic neodpovídá filtru" : "Tady začíná tvůj příběh"),
    el("p", "muted", total
      ? "Zkus jiné hledání nebo zruš filtr."
      : needsCar ? "Nejdřív přidej do garáže auto." : "Přidej první záznam – stačí stisknout N.")
  );

  if (!total) {
    box.append(needsCar
      ? makeButton("Přejít do garáže", "btn btn-blue", () => navigate("cars"))
      : makeButton(`+ Přidat ${ENTITY[state.view]}`, "btn btn-blue", () => openEditor(state.view)));
  }

  return box;
}

function renderRecords() {
  const container = $("#records");
  const records = visibleRecords();
  const total = forCar(db[state.view], state.carId).length;

  $("#record-count").textContent = `${records.length} / ${total}`;
  container.replaceChildren();
  renderBreakdown();

  if (!records.length && !(state.view === "cars" && !total)) {
    container.append(emptyState(total));
    return;
  }

  if (state.view === "rides" || state.view === "mods") {
    container.append(renderTable(records));
    return;
  }

  const grid = el("div", state.view === "cars" ? "car-grid" : "tyre-grid");

  records.forEach((record, index) => {
    const card = state.view === "cars" ? carCard(record) : tyreCard(record);
    card.style.setProperty("--i", index); // postupný nájezd karet
    if (record.id === state.flash) card.classList.add("flash");
    grid.append(card);
  });

  if (state.view === "cars") grid.append(addCarTile());
  container.append(grid);
}

/* ==========================================================
   FORMULÁŘ – generuje se ze schématu, validuje se průběžně
   ========================================================== */

function buildField(field, value) {
  const wrapper = el("div", field.type === "textarea" || field.type === "url" ? "field wide" : "field");
  const label = el("label", "mono", `${field.label}${field.required ? " *" : ""}`);
  let input;

  if (field.type === "select" || field.type === "car") {
    input = el("select");
    const options = field.type === "car"
      ? db.cars.map(car => [car.id, car.name])
      : field.options.map(option => [option, option]);

    input.append(...[["", "Vyber…"], ...options].map(([optionValue, text]) => makeOption(optionValue, text)));
  } else if (field.type === "textarea") {
    input = el("textarea");
  } else {
    input = el("input");
    input.type = field.type;
    if (field.type === "number") input.step = field.integer ? "1" : "0.01";
    if (field.type === "url") input.placeholder = "https://…";
  }

  input.id = `field-${field.key}`;
  input.name = field.key;
  input.value = value ?? "";
  input.setAttribute("aria-describedby", `error-${field.key}`);
  label.htmlFor = input.id;

  const error = el("small", "field-error");
  error.id = `error-${field.key}`;

  wrapper.append(label, input, error);
  return wrapper;
}

// preset = předvyplněné hodnoty (např. délka jízdy ze session)
function openEditor(type, id = null, preset = {}) {
  if (type !== "cars" && !db.cars.length) {
    toast("Nejdřív přidej do garáže alespoň jedno auto.", "error");
    return;
  }

  const record = db[type].find(item => item.id === id);
  const defaults = {
    carId: state.carId || db.cars[0]?.id,
    date: today(),
    track: state.view === "track" ? state.track : "",
    drive: "RWD",
    rating: 8,
    condition: 100,
    ...preset
  };

  state.editing = { type, id: record ? record.id : createId(), isNew: !record };

  $("#editor-title").textContent = `${record ? "Upravit" : "Přidat"} ${ENTITY[type]}`;
  $("#form-error").hidden = true;
  $("#form-fields").replaceChildren(
    ...SCHEMAS[type].map(field => buildField(field, record ? record[field.key] : defaults[field.key]))
  );

  $("#editor").showModal();
  $("#form-fields input, #form-fields select").focus();
}

function readForm() {
  const record = { id: state.editing.id };

  for (const field of SCHEMAS[state.editing.type]) {
    const value = $(`#field-${field.key}`).value.trim();
    record[field.key] = field.type === "number" && value !== "" ? Number(value) : value;
  }

  return record;
}

function showFieldError(key, message = "") {
  const input = $(`#field-${key}`);
  const field = input.closest(".field");
  field.classList.toggle("has-error", Boolean(message));
  field.classList.toggle("is-valid", !message);
  $(`#error-${key}`).textContent = message;

  if (message) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

// Živá validace: při opuštění pole a při psaní do pole, které už bylo zkontrolované
function liveValidate(event) {
  const key = event.target.name;
  const touched = event.target.closest(".has-error, .is-valid");
  if (!key || !state.editing || (event.type === "input" && !touched)) return;

  const errors = validateRecord(state.editing.type, readForm(), db);
  showFieldError(key, errors[key]);
}
