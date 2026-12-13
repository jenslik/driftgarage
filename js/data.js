"use strict";

/* ==========================================================
   DATA.JS – datový model, pomocné funkce, validace, úložiště
   ========================================================== */

const STORAGE_KEY = "driftGarage.data.v2";
const BACKUP_KEY = "driftGarage.backup";
const SESSION_KEY = "driftGarage.session"; // začátek běžící session (ms)

const TYPES = ["cars", "rides", "mods", "tyres"];
const THIS_YEAR = new Date().getFullYear();

const TITLES = {
  cars: "Moje garáž",
  track: "Trať",
  rides: "Historie jízd",
  mods: "Tuning a úpravy",
  tyres: "Pneumatiky",
  data: "Přenos dat"
};

// 4. pád pro texty typu „Přidat auto“, „Upravit jízdu“
const ENTITY = { cars: "auto", rides: "jízdu", mods: "úpravu", tyres: "sadu pneu" };

/*
 * Schéma je jediný popis polí. Generuje se z něj formulář,
 * validace, vyhledávání i import z CSV.
 */
const SCHEMAS = {
  cars: [
    { key: "name", label: "Název v garáži", type: "text", required: true },
    { key: "brand", label: "Značka", type: "text", required: true },
    { key: "model", label: "Model", type: "text", required: true },
    { key: "year", label: "Rok výroby", type: "number", min: 1900, max: THIS_YEAR, integer: true, required: true },
    { key: "power", label: "Výkon (HP)", type: "number", min: 1, max: 3000, integer: true, required: true },
    { key: "drive", label: "Pohon", type: "select", options: ["RWD", "AWD", "FWD"], required: true },
    { key: "image", label: "Fotografie – odkaz (nepovinné)", type: "url" },
    { key: "notes", label: "Poznámky", type: "textarea" }
  ],
  rides: [
    { key: "carId", label: "Auto", type: "car", required: true },
    { key: "date", label: "Datum jízdy", type: "date", required: true },
    { key: "track", label: "Trať / místo", type: "text", required: true },
    { key: "kind", label: "Typ jízdy", type: "select", options: ["Trénink", "Závod", "Volná jízda"], required: true },
    { key: "minutes", label: "Délka (min)", type: "number", min: 1, max: 1440, integer: true, required: true },
    { key: "rating", label: "Hodnocení (1–10)", type: "number", min: 1, max: 10, integer: true, required: true },
    { key: "notes", label: "Poznámky k jízdě", type: "textarea" }
  ],
  mods: [
    { key: "carId", label: "Auto", type: "car", required: true },
    { key: "name", label: "Název dílu / úpravy", type: "text", required: true },
    { key: "category", label: "Kategorie", type: "select", options: ["Motor", "Podvozek", "Kola", "Brzdy", "Vzhled", "Jiné"], required: true },
    { key: "cost", label: "Cena (Kč)", type: "number", min: 0, max: 100000000, required: true },
    { key: "date", label: "Datum montáže", type: "date", required: true },
    { key: "notes", label: "Poznámky", type: "textarea" }
  ],
  tyres: [
    { key: "carId", label: "Auto", type: "car", required: true },
    { key: "name", label: "Název sady", type: "text", required: true },
    { key: "tyreType", label: "Typ pneumatik", type: "select", options: ["Street", "Semi-slick", "Slick"], required: true },
    { key: "condition", label: "Odhadovaný stav (%)", type: "number", min: 0, max: 100, integer: true, required: true },
    { key: "notes", label: "Poznámky", type: "textarea" }
  ]
};

// Podle kterého pole filtrují „chipy“
const FILTER_FIELDS = { cars: "drive", rides: "kind", mods: "category", tyres: "tyreType" };

// Možnosti řazení [klíč, popisek]; první je výchozí
const SORTS = {
  cars: [["name", "Název"], ["power", "Výkon"], ["year", "Rok výroby"], ["rating", "Hodnocení"]],
  rides: [["date", "Datum"], ["rating", "Hodnocení"], ["minutes", "Délka"], ["track", "Trať"]],
  mods: [["date", "Datum"], ["cost", "Cena"], ["name", "Název"], ["category", "Kategorie"]],
  tyres: [["condition", "Stav"], ["name", "Název"]]
};

// Sloupce tabulek (jízdy a úpravy se zobrazují tabulkou)
const COLUMNS = {
  rides: [["carId", "Auto"], ["date", "Datum"], ["track", "Trať"], ["kind", "Typ"], ["minutes", "Délka"], ["rating", "Hodnocení"]],
  mods: [["carId", "Auto"], ["name", "Úprava"], ["category", "Kategorie"], ["date", "Datum"], ["cost", "Cena"]]
};

let db = emptyDatabase();

/* ==========================================================
   POMOCNÉ FUNKCE
   ========================================================== */

function emptyDatabase() {
  return { cars: [], rides: [], mods: [], tyres: [] };
}

// Datum → "RRRR-MM-DD" v místním čase
function isoDate(date) {
  const pad = number => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function today() {
  return isoDate(new Date());
}

// Pro hledání bez ohledu na velikost písmen a diakritiku: „Žlutá“ → „zluta“
function normalized(value) {
  return String(value ?? "")
    .trim()
    .toLocaleLowerCase("cs")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, ""); // odstraní diakritická znaménka
}

const MONEY = new Intl.NumberFormat("cs-CZ", { style: "currency", currency: "CZK", maximumFractionDigits: 0 });
const NUMBER = new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: 0 });

// 165 → "2:45" (hodiny:minuty) pro velká čísla v telemetrii
function hoursMinutes(minutes) {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

function decimal(value) {
  return value.toLocaleString("cs-CZ", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function duration(minutes) {
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function formatDate(value) {
  const [year, month, day] = value.split("-");
  return `${Number(day)}. ${Number(month)}. ${year}`;
}

function carName(id) {
  return db.cars.find(car => car.id === id)?.name ?? "Neznámé auto";
}

// Záznamy jednoho auta; bez carId vrátí všechny
function forCar(list, carId) {
  return carId ? list.filter(record => record.carId === carId) : list;
}

function sum(list, key) {
  return list.reduce((total, record) => total + record[key], 0);
}

function average(list, key) {
  return list.length ? sum(list, key) / list.length : null;
}

// Souhrn jednoho auta – používá karta, detail i souboj VS
function carStats(id) {
  const rides = forCar(db.rides, id);
  return {
    power: db.cars.find(car => car.id === id).power,
    rides: rides.length,
    rating: average(rides, "rating"), // null = bez jízd
    minutes: sum(rides, "minutes"),
    cost: sum(forCar(db.mods, id), "cost")
  };
}

function createId() {
  const allIds = TYPES.flatMap(type => db[type].map(record => record.id));
  let id;

  do {
    id = crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  } while (allIds.includes(id));

  return id;
}

/* ==========================================================
   VALIDACE
   ========================================================== */

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  // Neexistující datum (např. 2026-02-31) se po převodu změní
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime())
    && date.toISOString().slice(0, 10) === value
    && value >= "1900-01-01"
    && value <= today();
}

function validUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

// Vrátí text chyby jednoho pole, nebo "" když je hodnota v pořádku
function checkField(field, value, database) {
  if (value === "") return field.required ? "Toto pole je povinné." : "";

  if (field.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return "Zadej platné číslo.";
    if (value < field.min || value > field.max) return `Povolený rozsah je ${field.min} až ${field.max}.`;
    if (field.integer && !Number.isInteger(value)) return "Zadej celé číslo.";
    if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) return "Nejvýše dvě desetinná místa.";
    return "";
  }

  if (typeof value !== "string") return "Hodnota musí být text.";

  const maxLength = field.type === "text" ? 120 : 2000;

  if (value.length > maxLength) return `Maximálně ${maxLength} znaků.`;
  if (field.required && !value.trim()) return "Toto pole je povinné.";
  if (field.options && !field.options.includes(value)) return "Vyber jednu z nabízených hodnot.";
  if (field.type === "date" && !validDate(value)) return "Zadej skutečné datum od roku 1900 do dneška.";
  if (field.type === "url" && !validUrl(value)) return "Odkaz musí začínat http:// nebo https://.";
  if (field.type === "car" && !database.cars.some(car => car?.id === value)) return "Vybrané auto neexistuje.";

  return "";
}

// Vrátí objekt { klíč: "text chyby" }; prázdný objekt = záznam je platný
function validateRecord(type, record, database) {
  if (!record || typeof record !== "object") return { id: "Záznam není platný objekt." };

  const errors = {};

  if (typeof record.id !== "string" || !/^[\w-]{1,100}$/.test(record.id)) {
    errors.id = "Neplatné ID.";
  }

  for (const field of SCHEMAS[type]) {
    const message = checkField(field, record[field.key] ?? "", database);
    if (message) errors[field.key] = message;
  }

  // Pravidlo navíc: název auta je unikátní (bez ohledu na velikost písmen a diakritiku)
  const duplicate = type === "cars" && !errors.name && database.cars.some(car =>
    car?.id !== record.id && normalized(car?.name) === normalized(record.name)
  );

  if (duplicate) errors.name = "Auto s tímto názvem už v garáži je.";

  return errors;
}

function fieldLabel(type, key) {
  return SCHEMAS[type].find(field => field.key === key)?.label ?? key;
}

/*
 * Zkontroluje celou databázi (při načtení, ukládání i importu).
 * labelOf určuje, jak se v chybě označí záznam (u CSV číslo řádku).
 */
function validateDatabase(database, labelOf = (type, index) => `${TITLES[type]}, záznam ${index + 1}`) {
  if (!database || typeof database !== "object" || !TYPES.every(type => Array.isArray(database[type]))) {
    return ["Neplatná struktura dat."];
  }

  const errors = [];
  const ids = new Set();

  for (const type of TYPES) {
    database[type].forEach((record, index) => {
      const label = labelOf(type, index, record);

      if (ids.has(record?.id)) errors.push(`${label}: duplicitní ID „${record.id}“.`);
      ids.add(record?.id);

      for (const [key, message] of Object.entries(validateRecord(type, record, database))) {
        errors.push(`${label}, ${fieldLabel(type, key)}: ${message}`);
      }
    });
  }

  return errors;
}

/* ==========================================================
   LOCALSTORAGE
   ========================================================== */

function loadDatabase() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return emptyDatabase();

  let errors;

  try {
    const parsed = JSON.parse(saved);
    errors = validateDatabase(parsed);
    if (!errors.length) return parsed;
  } catch {
    errors = ["Uložený obsah není platný JSON."];
  }

  // Poškozená data nemažeme – odložíme je stranou a začneme načisto
  localStorage.setItem(BACKUP_KEY, saved);
  throw new Error(
    `Uložená data jsou poškozená, začínáš s prázdnou garáží. Původní obsah je zálohován pod klíčem ${BACKUP_KEY}.\n${errors[0]}`
  );
}

// Uloží novou verzi dat. Stav aplikace (db) se změní až po úspěšném uložení.
function saveDatabase(next) {
  const errors = validateDatabase(next);

  if (errors.length) {
    toast(`Data nebyla uložena:\n${errors.slice(0, 3).join("\n")}`, "error");
    return false;
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    toast("Uložení selhalo – úložiště prohlížeče je plné nebo zakázané.", "error");
    return false;
  }

  db = next;
  return true;
}
