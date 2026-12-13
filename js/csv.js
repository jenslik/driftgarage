"use strict";

/* ==========================================================
   CSV.JS – export, čtení CSV a import se zálohou
   ========================================================== */

// Jeden soubor pro všechny kolekce; sloupec "type" říká, kam řádek patří
const CSV_HEADERS = [
  "type", "id", "carId", "name", "brand", "model", "year",
  "power", "drive", "image", "date", "track", "kind",
  "minutes", "rating", "category", "cost", "tyreType",
  "condition", "notes"
];

let pendingImport = null;

/* ==========================================================
   EXPORT
   ========================================================== */

// Každou hodnotu dáme do uvozovek, uvozovky uvnitř zdvojíme: a"b → "a""b"
function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function exportCSV() {
  const rows = [CSV_HEADERS.join(";")];

  for (const type of TYPES) {
    for (const record of db[type]) {
      rows.push(CSV_HEADERS.map(key => csvCell(key === "type" ? type : record[key])).join(";"));
    }
  }

  // ﻿ (BOM) – Excel pak pozná UTF-8 a zobrazí správně diakritiku
  const blob = new Blob(["﻿" + rows.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `DriftGarage-${today()}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);

  toast(`Export hotov – ${rows.length - 1} záznamů staženo do CSV.`);
}

/* ==========================================================
   PARSER
   Čteme znak po znaku:
   - středník odděluje pole, konec řádku odděluje záznamy,
   - v uvozovkách smí být středník i nový řádek,
   - "" uvnitř uvozovek znamená jednu uvozovku.
   Každý řádek si pamatuje číslo řádku v souboru (row.line).
   ========================================================== */

function parseCSV(source) {
  const text = source.replace(/^﻿/, ""); // BOM na začátku souboru ignorujeme
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let afterQuote = false;
  let line = 1;
  let rowLine = 1;

  function endField() {
    row.push(field);
    field = "";
    afterQuote = false;
  }

  function endRow() {
    endField();
    if (row.length > 1 || row[0] !== "") rows.push(Object.assign(row, { line: rowLine }));
    row = [];
    rowLine = line;
  }

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (char === "\n") line++;

    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; afterQuote = true; }
      else field += char;
    } else if (char === '"') {
      if (field !== "" || afterQuote) throw new Error(`Řádek ${line}: uvozovka uprostřed hodnoty.`);
      quoted = true;
    } else if (char === ";") {
      endField();
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[i + 1] === "\n") { i++; line++; }
      endRow();
    } else {
      if (afterQuote) throw new Error(`Řádek ${line}: za uzavírací uvozovkou chybí středník.`);
      field += char;
    }
  }

  if (quoted) throw new Error("Soubor obsahuje neuzavřené uvozovky.");
  if (field !== "" || row.length || afterQuote) endRow();

  return rows;
}

// Převede text CSV na databázi. Vrací { database, errors }.
function databaseFromCSV(text) {
  const rows = parseCSV(text);
  const header = rows.shift();

  if (!header) throw new Error("Soubor je prázdný.");
  if (header.map(name => name.trim()).join(";") !== CSV_HEADERS.join(";")) {
    throw new Error(`Hlavička neodpovídá formátu DriftGarage. Očekáváno:\n${CSV_HEADERS.join(";")}`);
  }

  const database = emptyDatabase();
  const errors = [];
  const lines = new Map(); // záznam → "Řádek N" pro čitelné chyby

  for (const row of rows) {
    const label = `Řádek ${row.line}`;

    if (row.length !== CSV_HEADERS.length) {
      errors.push(`${label}: očekáváno ${CSV_HEADERS.length} sloupců, nalezeno ${row.length}.`);
      continue;
    }

    const raw = Object.fromEntries(CSV_HEADERS.map((key, index) => [key, row[index].trim()]));

    if (!TYPES.includes(raw.type)) {
      errors.push(`${label}: neznámý typ záznamu „${raw.type}“.`);
      continue;
    }

    const record = { id: raw.id };

    for (const field of SCHEMAS[raw.type]) {
      const value = raw[field.key];
      const isNumber = field.type === "number" && value !== "";
      // Číslo jen s desetinnou tečkou; „abc“ nebo „1,5“ se stane NaN a validace ho odmítne
      record[field.key] = isNumber ? (/^-?\d+(\.\d+)?$/.test(value) ? Number(value) : NaN) : value;
    }

    lines.set(record, label);
    database[raw.type].push(record);
  }

  errors.push(...validateDatabase(database, (type, index, record) => lines.get(record)));
  return { database, errors };
}

/* ==========================================================
   IMPORT: kontrola → náhled → potvrzení → nahrazení
   ========================================================== */

function showReport(kind, lines) {
  const report = $("#import-report");
  report.className = `report ${kind}`;
  report.replaceChildren(...lines.map(text => el("li", "", text)));
}

async function inspectImport(file) {
  pendingImport = null;
  $("#import-button").disabled = true;

  if (!file) return showReport("", []);
  if (!/\.csv$/i.test(file.name)) return showReport("error", ["Vyber soubor s příponou .csv."]);
  if (file.size > 5 * 1024 * 1024) return showReport("error", ["Soubor je větší než 5 MB."]);

  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    return showReport("error", ["Soubor není v kódování UTF-8."]);
  }

  let result;
  try {
    result = databaseFromCSV(text);
  } catch (error) {
    return showReport("error", ["Import zastaven, garáž se nezměnila.", error.message]);
  }

  if (result.errors.length) {
    return showReport("error", [
      `Import zastaven, garáž se nezměnila. Počet chyb: ${result.errors.length}`,
      ...result.errors.slice(0, 25)
    ]);
  }

  pendingImport = result.database;
  showReport("ok", [
    `Soubor „${file.name}“ je v pořádku.`,
    ...TYPES.map(type => `${TITLES[type]}: ${result.database[type].length}`),
    "Import nahradí celou současnou garáž."
  ]);
  $("#import-button").disabled = false;
}

async function importDatabase() {
  if (!pendingImport) return;

  const confirmed = await askConfirmation(
    "Nahradit celou garáž?",
    "Současná data budou nahrazena obsahem CSV. Hned potom půjde změnu vrátit tlačítkem v oznámení.",
    "Nahradit data"
  );

  if (!confirmed || !saveWithUndo(pendingImport, "Garáž byla obnovena z CSV.")) return;

  pendingImport = null;
  $("#csv-file").value = "";
  $("#import-button").disabled = true;
  showReport("ok", ["Import dokončen."]);
}

async function clearDatabase() {
  const confirmed = await askConfirmation(
    "Vymazat všechna data?",
    "Smažou se všechna auta, jízdy, úpravy i pneumatiky. Doporučujeme nejdřív stáhnout CSV zálohu.",
    "Vymazat garáž"
  );

  if (confirmed) saveWithUndo(emptyDatabase(), "Garáž byla vymazána.");
}
