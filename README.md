# DriftGarage

Osobní „garáž“ pro drift a trackday nadšence. Aplikace eviduje **auta** a k nim **jízdy**, **úpravy (tuning)** a **sady pneumatik**. Počítá souhrny (čas na trati, investice, průměrné hodnocení, stav pneumatik) a umí zálohu do CSV i obnovu z CSV.

Čisté HTML, CSS a JavaScript, bez knihoven, bez serveru, bez placených služeb.

## Spuštění

1. Rozbal ZIP.
2. Otevři `index.html` v moderním prohlížeči (Chrome, Edge, Firefox, Safari), stačí dvojklik.

Není potřeba instalace ani internet. Data se ukládají do `localStorage` prohlížeče a zůstanou zachována i po obnovení stránky (F5).

## Funkce

| Oblast | Co aplikace umí |
|---|---|
| Data a CRUD | 4 kolekce (`cars`, `rides`, `mods`, `tyres`), každý záznam má unikátní `id` (UUID). Přidání, zobrazení, úprava a mazání s potvrzovacím dialogem. Smazání auta smaže i jeho jízdy, úpravy a pneumatiky. Po smazání lze akci **vrátit zpět**. |
| Úložiště | `localStorage` (klíč `driftGarage.data.v2`). Data se před uložením validují. Poškozená data se neztratí: odloží se pod klíč `driftGarage.backup`. |
| Formuláře | Formuláře pro auto, jízdu, úpravu a pneumatiky se generují ze schématu. Validace: povinná pole, čísla a rozsahy (rok 1900–letos, výkon 1–3000 HP, hodnocení 1–10, stav 0–100 %), skutečné datum (ne v budoucnu), odkaz musí být http(s). **Pravidla navíc:** název auta nesmí být duplicitní (bez ohledu na velikost písmen a diakritiku) a jízda, úprava nebo pneumatika musí patřit existujícímu autu. Chyby se ukazují **už při vyplňování** a neplatný záznam se neuloží, ani při úpravě. |
| Ovládání | Vyhledávání bez ohledu na diakritiku („zluta“ najde „Žlutá“), filtr přes tlačítka („chipy“) s počty, řazení výběrem nebo klikem na hlavičku tabulky (↑/↓), rozpad investic podle kategorie (kliknutím na kategorii se vyfiltruje). Zkratky: `N` přidá nový záznam, `/` skočí do hledání. |
| Souhrny | Telemetrie: počet aut, jízd, hodiny na trati, Kč v tuningu a **level řidiče** (Rookie → Legenda podle minut na trati). Detail auta má vlastní souhrn. Pneumatiky mají barevný stav (pod 30 % varování). |
| Ghost Lap mapa | Sekce Trať: každá jízda je „duch“, který jezdí po SVG trati. Úhel natočení odpovídá hodnocení, doba kola délce jízdy. Tvar tratě se odvodí z jejího názvu. Kliknutím v legendě se jeden duch zvýrazní. |
| Kalendář jízd | Mřížka posledních 12 měsíců, sytost barvy podle minut na trati v daný den. |
| Souboj VS | Porovnání dvou aut: výkon, Ø hodnocení, čas na trati a tuning. Lepší hodnota svítí modře. |
| Live session | Stopky v horní liště. Po zastavení se otevře formulář jízdy s předvyplněnou délkou. Běžící session přežije i F5. |
| Zpětná vazba | Oznámení (toast) po každé akci, prázdný stav s tlačítkem pro první záznam, zvýraznění právě uloženého záznamu. |
| Adresa | Pohled je v adrese (`#rides/<id-auta>`), takže po F5 zůstane otevřená stejná sekce. |
| Design | Styl „Ghost Lap“: černá + elektrická modrá, úzké písmo Archivo a JetBrains Mono (uložená ve složce `fonts/`, licence OFL, fungují offline). Efekty při scrollu jsou čisté CSS (`animation-timeline`). Responzivní rozvržení (na mobilu spodní navigace a tabulky jako karty), ovládání klávesnicí, `prefers-reduced-motion`. |

## Struktura kódu

```
index.html      – struktura stránky, dialogy
style.css       – vzhled („Ghost Lap“), animace, responzivita
js/data.js      – schéma dat, pomocné funkce, validace, localStorage
js/csv.js       – export, parser CSV, import s kontrolou
js/ui.js        – vykreslování (telemetrie, karty, tabulky, formulář, toasty)
js/track.js     – mapa tratě s duchy, kalendář, souboj aut, level, session
js/app.js       – stav aplikace, navigace, ukládání a mazání, události
fonts/          – písma Archivo a JetBrains Mono + licence OFL
test-data/      – testovací CSV soubory
```

Uživatelský text se do stránky vkládá výhradně přes `textContent`, nikdy přes `innerHTML`.

## CSV formát

- Kódování **UTF-8** (s BOM, aby ho správně otevřel i Excel), oddělovač **středník** `;`, konce řádků CRLF.
- Každá hodnota je v uvozovkách, uvozovka uvnitř hodnoty se zdvojí (`""`). Hodnota smí obsahovat středník i nový řádek.
- Jeden soubor obsahuje všechny kolekce. Sloupec `type` určuje, kam řádek patří. Nepoužité sloupce zůstávají prázdné.
- Desetinná čísla se píší s tečkou (`18000.50`).

Hlavička (musí přesně souhlasit):

```
type;id;carId;name;brand;model;year;power;drive;image;date;track;kind;minutes;rating;category;cost;tyreType;condition;notes
```

| type | Používané sloupce |
|---|---|
| `cars` | id, name, brand, model, year, power, drive (RWD/AWD/FWD), image, notes |
| `rides` | id, carId, date (RRRR-MM-DD), track, kind (Trénink/Závod/Volná jízda), minutes, rating, notes |
| `mods` | id, carId, name, category (Motor/Podvozek/Kola/Brzdy/Vzhled/Jiné), cost, date, notes |
| `tyres` | id, carId, name, tyreType (Street/Semi-slick/Slick), condition, notes |

**Import** se nejdřív zkontroluje celý: hlavička, počet sloupců, typ záznamu, datové typy a rozsahy, duplicitní ID, duplicitní názvy aut i existence auta u navázaných záznamů. Chyby se vypíšou s číslem řádku v souboru. Při jakékoliv chybě se nic nezmění. Platný soubor po potvrzení **nahradí** celou garáž (data se neslučují) a změnu jde hned vrátit tlačítkem „Vrátit zpět“.

### Testovací soubory (`test-data/`)

| Soubor | Obsah |
|---|---|
| `validni.csv` | 2 auta, jízda, úprava a sada pneumatik, import projde |
| `chybne.csv` | záporný výkon, chybějící název, neexistující auto, délka jízdy 0, hodnocení 15, import je odmítnut |
| `specialni-znaky.csv` | diakritika, středník a uvozovky uvnitř hodnot, víceřádková poznámka |

Doporučený test: Export → Přenos dat → Vymazat vše → Import staženého souboru → data jsou zpět.

## Využití AI

Při vývoji jsem použil AI asistenta (Claude) jako pomocníka: návrh vzhledu „Ghost Lap“ a mapy tratě s duchy, rozdělení kódu do souborů, zkrácení a zpřehlednění funkcí, kontrola CSV parseru a sepsání README. Všechen kód jsem prošel, otestoval podle zadání a umím ho vysvětlit. Za výsledek odpovídám já.
