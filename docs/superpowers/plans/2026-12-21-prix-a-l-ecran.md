# Prix à l'écran : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** un filtre d'objets qui suit les prix de poe.ninja, puis des pastilles de prix à côté des étiquettes au sol, lues à l'écran quand le jeu est au premier plan.

**Architecture:** le métier (marché, filtre, dictionnaire des noms, pastilles, détection de mouvement) vit dans `src/core/` sans Electron et se teste par `node --test`. `src/main/` lance le programme d'aide PowerShell (fenêtre au premier plan, lecture de texte de Windows), écrit le filtre et orchestre. `src/renderer/` capture l'écran (fenêtre cachée) et dessine les pastilles (fenêtre transparente qui laisse passer les clics).

**Tech Stack:** Node 24, Electron 45, PowerShell 5.1 avec `Windows.Media.Ocr`, `node:test`. Aucune dépendance nouvelle.

**Spec:** `docs/superpowers/specs/2026-12-21-prix-a-l-ecran-design.md`

## Global Constraints

- Prose affichée en français, code et commentaires en anglais. Commits en français.
- Aucune lecture de la mémoire du jeu, aucune touche ni aucun clic envoyés au jeu. L'écran n'est capturé que si la fenêtre du jeu est au premier plan ; le titre de la fenêtre ne sort jamais du programme d'aide et n'est jamais journalisé.
- Aucune dépendance npm nouvelle, aucun module natif.
- poe.ninja relu au plus toutes les 30 minutes. `User-Agent` comme aujourd'hui (`userAgent(settings.contact)`).
- Paliers : « haut » à partir de 1 div, « fort » de 20 ex à 1 div, « moyen » de 2 à 20 ex, rien sous 2 ex. Couleur du texte des uniques : `175 96 37`.
- Pastilles : seuil par défaut 1 ex ; à partir de 1 div en divines, sinon en exalts ; une décimale sous 10, un entier à partir de 10 ; l'unité d'une fourchette suit son maximum.
- Capture : au plus 10 images/s ; vignette 160 × 90 ; stable après 2 images ; au plus une lecture par seconde quand l'image reste stable.
- Fichier du filtre : `poe2-prix.filter` dans `<Documents>\My Games\Path of Exile 2`.
- `npm test` vert sous Windows.

## Review Focus

1. **Syntaxe refusée par le jeu** (mot-clé, couleur ou forme inconnus) : le jeu refuserait tout le filtre. Test : `filter.test.js`, « every line uses a known keyword ».
2. **Filtre de base avec BOM et fins de ligne CRLF** : un BOM au milieu de notre fichier casserait la lecture. Test : `filter.test.js`, « base filter is appended without its BOM ».
3. **Mot isolé ou phrase de discussion** (« ORB », « WTB DIVINE ORB 50 ») : pas de nom fantôme, et le nom réel trouvé au milieu. Test : `labels.test.js`, « a lone ORB is not a name ».
4. **Ligne non JSON du programme d'aide** (avertissement PowerShell, caractère de contrôle) : ignorée, sans plantage. Test : `screen-helper.test.js`, « garbage lines are skipped ».
5. **Écran à l'échelle 150 %** : les pastilles se placent en pixels logiques. Test : `badges.test.js`, « coordinates are divided by the scale factor ».

---

### Task 1: Marché (uniques par base, gemmes par niveau)

**Files:**
- Modify: `src/core/ninja.js` (types et lecture des uniques ; `items` dans le carnet)
- Create: `src/core/market.js`
- Test: `test/market.test.js`

**Interfaces:**
- Produces:
  - `NINJA_UNIQUE_TYPES = ['UniqueWeapons','UniqueArmours','UniqueAccessories','UniqueFlasks','UniqueJewels','UniqueCharms','UniqueTablets']`
  - `NinjaClient#uniques(league) → Promise<Array<line>>` (type par type, 250 ms entre deux, un type en échec est sauté)
  - `buildPriceBook(...)` gagne `items: Array<{name, divine, image}>` et `icons: {divine, exalted}` (adresses `image`)
  - `groupUniques(lines, {minListings = 3}) → Map<baseType, {min, max}>` (en divines)
  - `gemLevel(name) → {base, level} | null`
  - `buildMarket(book, uniqueLines) → {exaltedPerDivine, stackables: Array<{name, divine, image, base?, level?}>, uniqueBases: Array<{base, min, max}>, icons}`

- [ ] **Step 1: Write the failing tests**

```js
test('unique lines are grouped by base with min and max', () => {
  const m = groupUniques([u('A', 'Shrine Sceptre', 0.66), u('B', 'Shrine Sceptre', 0.19), u('C', 'Torment Club', 0.07)]);
  assert.deepEqual(m.get('Shrine Sceptre'), { min: 0.19, max: 0.66 });
});
test('corrupted and thin unique lines are left out', () => {
  const m = groupUniques([u('A', 'X', 5, { corrupted: true }), u('B', 'X', 1, { listingCount: 2 }), u('C', 'X', 0.5)]);
  assert.deepEqual(m.get('X'), { min: 0.5, max: 0.5 });
});
test('gem names give base and level', () => {
  assert.deepEqual(gemLevel('Uncut Skill Gem (Level 20)'), { base: 'Uncut Skill Gem', level: 20 });
  assert.equal(gemLevel('Divine Orb'), null);
});
test('market keeps stackables with gem level and the exalted rate', () => { /* buildMarket on a small book */ });
```

(`u(name, baseType, primaryValue, extra)` builds a line with `listingCount: 10, corrupted: false` by default.)

- [ ] **Step 2: Run `node --test test/market.test.js`** — expected: FAIL, module missing.
- [ ] **Step 3: Implement** `groupUniques`, `gemLevel`, `buildMarket` in `src/core/market.js`, and the `ninja.js` additions. Values ≤ 0 are skipped.
- [ ] **Step 4: Run `npm test`** — expected: all PASS.
- [ ] **Step 5: Commit** `Marché : uniques regroupés par base, niveau des gemmes`.

### Task 2: Générateur du filtre

**Files:**
- Create: `src/core/filter.js`
- Test: `test/filter.test.js`

**Interfaces:**
- Consumes: `buildMarket(...)` (Task 1)
- Produces:
  - `tierFor(divine, exaltedPerDivine) → 'top'|'high'|'mid'|null`
  - `buildFilter(market, {league, date, baseText = '', baseName = ''}) → string`
  - `FILTER_FILE = 'poe2-prix.filter'`

Styles exacts (texte ; fond ; bord ; taille ; effets), objets empilables :
- top : `200 20 30` ; `255 255 255` ; `200 20 30` ; 45 ; `PlayAlertSound 6 300`, `PlayEffect Red`, `MinimapIcon 0 Red Star`
- high : `255 255 255` ; `217 101 28` ; `255 178 122` ; 42 ; `PlayAlertSound 2 200`, `PlayEffect Orange Temp`, `MinimapIcon 1 Orange Circle`
- mid : `58 42 0` ; `227 193 78` ; `255 240 176` ; 38 ; aucun effet

Bases d'uniques : `Rarity Unique`, texte toujours `175 96 37`, bord `175 96 37`, fond `255 255 255` (top), `30 15 5` (high), `0 0 0` (mid), mêmes tailles et effets avec `Brown` à la place de `Red` et `Orange`.

- [ ] **Step 1: Write the failing tests**

```js
test('items are sorted into tiers by price', () => {
  assert.equal(tierFor(1, 300), 'top'); assert.equal(tierFor(0.1, 300), 'high');
  assert.equal(tierFor(0.01, 300), 'mid'); assert.equal(tierFor(0.005, 300), null);
});
test('each tier block lists its base types with ==', () => {
  assert.match(buildFilter(m, opts), /Show # poe2-prix top\n\tBaseType == "Divine Orb" "Perfect Exalted Orb"\n/);
});
test('unique bases get Rarity Unique and keep the unique text colour', () => { /* block has Rarity Unique, SetTextColor 175 96 37 255 */ });
test('uncut gems use base type and item level', () => { /* BaseType == "Uncut Skill Gem" and ItemLevel == 20 in one block */ });
test('below 2 ex nothing is written', () => { /* "Orb of Alchemy" absent */ });
test('our blocks come before the base filter', () => { /* index of last "# poe2-prix" < index of base text */ });
test('base filter is appended without its BOM', () => {
  const out = buildFilter(m, { ...opts, baseText: '\uFEFFShow\r\n\tRarity Rare\r\n', baseName: 'NeverSink.filter' });
  assert.equal(out.includes('\uFEFF'), false); assert.match(out, /Show\r\n\tRarity Rare/);
});
test('every line uses a known keyword', () => { /* each non-empty, non-comment line of our part starts with Show, BaseType, Rarity, ItemLevel, SetFontSize, SetTextColor, SetBorderColor, SetBackgroundColor, PlayAlertSound, PlayEffect, MinimapIcon; colours and shapes from the game's lists */ });
test('header says the file is rewritten', () => { /* first lines: league, date, "réécrit par poe2-prix" */ });
```

- [ ] **Step 2: Run `node --test test/filter.test.js`** — expected: FAIL.
- [ ] **Step 3: Implement** `src/core/filter.js`. Names containing `"` are skipped. One block per tier for plain names, one per tier for unique bases, one per gem (base, level).
- [ ] **Step 4: Run `npm test`** — expected: PASS.
- [ ] **Step 5: Commit** `Filtre de marché : paliers de prix, uniques par base, gemmes par niveau`.

### Task 3: Filtre dans l'application

**Files:**
- Create: `src/main/filter-file.js`
- Modify: `src/main/settings.js` (réglages `screenPrices: true`, `minBadgeEx: 1`, `baseFilter: ''`), `src/main/main.js` (marché mémorisé 30 min, écriture au démarrage, menu « Filtre de marché »)
- Test: `test/filter-file.test.js`

**Interfaces:**
- Consumes: `buildFilter`, `FILTER_FILE` (Task 2), `buildMarket` (Task 1)
- Produces:
  - `filtersDir(documentsDir) → string` (`<documents>/My Games/Path of Exile 2`)
  - `listBaseFilters(dir) → Promise<string[]>` (fichiers `.filter`, sans le nôtre, triés)
  - `writeFilterFile(dir, text) → Promise<string>` (écrit `poe2-prix.filter.tmp` puis renomme ; crée le dossier ; rend le chemin)
  - dans `main.js` : `getMarket` (mémo 30 min) et `regenerateFilter({notify})`

- [ ] **Step 1: Write the failing tests** (dossier temporaire `mkdtemp`) : « lists base filters without ours », « writes the filter and replaces the old one », « creates the folder when missing ».
- [ ] **Step 2: Run** — expected: FAIL.
- [ ] **Step 3: Implement** `filter-file.js`, then in `main.js`: marché = carnet + `ninja.uniques()` mis en cache dans `cache/uniques.json` (30 min) ; filtre écrit au démarrage ; menu « Filtre de marché » avec « Filtre de base » (radio : « Aucun » + liste), « Mettre à jour le filtre », « Ouvrir le dossier des filtres ». Bulle après écriture : « Filtre mis à jour. Rechargez-le dans le jeu : Options, Jeu, Filtre d'objets. »
- [ ] **Step 4: Run `npm test`, then `npm start` once** with `POE2_PRIX_LOG` and check that the file exists and starts with our header.
- [ ] **Step 5: Commit** `Filtre écrit dans le dossier du jeu, choix du filtre de base dans le menu`.

### Task 4: Dictionnaire des noms

**Files:**
- Create: `src/core/labels.js`
- Test: `test/labels.test.js`

**Interfaces:**
- Consumes: market (Task 1)
- Produces:
  - `normalize(text) → string` (majuscules, `’` → `'`, apostrophes retirées, tout ce qui n'est ni lettre ni chiffre devient espace, espaces simples)
  - `maxEdits(length) → number` (0 sous 5, sinon `max(1, floor(length / 8))`)
  - `buildDictionary(market) → {entries: Array<{key, name, kind: 'stackable'|'uniqueBase', divine?, min?, max?}>, byWords: Map<number, entries[]>}`
  - `findNames(words: string[], dict) → Array<{start, end, entry}>` (end exclus)

- [ ] **Step 1: Write the failing tests**

```js
test('OCR slip is corrected', () => { assert.equal(names(['GEMCUITER\'S', 'PRISM'])[0], "Gemcutter's Prism"); });
test('longest name wins', () => { assert.deepEqual(names(['GREATER', 'EXALTED', 'ORB']), ['Greater Exalted Orb']); });
test('two labels on one line are both found', () => { assert.deepEqual(names(['DIVINE', 'ORB', 'CHAOS', 'ORB']), ['Divine Orb', 'Chaos Orb']); });
test('a lone ORB is not a name', () => {
  assert.deepEqual(names(['ORB']), []);
  assert.deepEqual(names(['WTB', 'DIVINE', 'ORB', '50']), ['Divine Orb']);
});
test('short names need an exact match', () => { /* 4-letter key with one wrong letter: no match */ });
test('a tie between two names gives nothing', () => { /* two keys at the same distance from the read text */ });
test('gem with level matches the full name', () => { assert.deepEqual(names(['UNCUT', 'SKILL', 'GEM', '(LEVEL', '19)']), ['Uncut Skill Gem (Level 19)']); });
```

- [ ] **Step 2: Run** — expected: FAIL.
- [ ] **Step 3: Implement.** Edit distance with an early exit once over the limit; spans tried from 6 words down to 1.
- [ ] **Step 4: Run `npm test`** — expected: PASS.
- [ ] **Step 5: Commit** `Reconnaissance des noms d'objets lus à l'écran`.

### Task 5: Pastilles

**Files:**
- Create: `src/core/badges.js`
- Test: `test/badges.test.js`

**Interfaces:**
- Consumes: `findNames`, dictionary entries (Task 4)
- Produces:
  - `formatBadge(entry, exaltedPerDivine) → {text, unit: 'div'|'ex'}`
  - `badgeMaxEx(entry, exaltedPerDivine) → number`
  - `UNIQUE_TEXT = [175, 96, 37]`, `isUniqueColour(rgb) → boolean` (distance euclidienne ≤ 45)
  - `labelTextColour(rgba, width, box) → [r, g, b]` (médiane de la boîte = fond ; moyenne des 15 % de pixels les plus éloignés)
  - `planBadges(lines, dict, frame: {rgba, width}, {exaltedPerDivine, minEx}) → Array<{x, y, h, text, unit}>` en pixels de l'image ; `lines` comme le programme d'aide les rend (`{words: [[text, x, y, w, h], …]}`)
  - `toDip(badge, scaleFactor, origin) → badge`

- [ ] **Step 1: Write the failing tests**

```js
test('prices under 10 keep one decimal', () => { assert.deepEqual(formatBadge(st(4.33 / 300), 300), { text: '4,3', unit: 'ex' }); });
test('1 div and more are in divines', () => { assert.deepEqual(formatBadge(st(6.01), 300), { text: '6', unit: 'div' }); });
test('range unit follows the maximum', () => { assert.deepEqual(formatBadge(ub(0.19, 0.66), 300), { text: '57–198', unit: 'ex' }); });
test('below the threshold nothing is shown', () => { /* planBadges with minEx 5 drops a 4,3 ex entry */ });
test('a base type needs the unique colour', () => { /* same line, yellow text → no badge; 175 96 37 → badge */ });
test('badge sits right of the name, centered', () => { /* x = right of last word + 8, y = middle, h = line height */ });
test('coordinates are divided by the scale factor', () => { /* toDip at 1.5 */ });
```

- [ ] **Step 2: Run** — expected: FAIL.
- [ ] **Step 3: Implement.** Numbers with `toLocaleString('fr-BE')`; ranges joined with `–`.
- [ ] **Step 4: Run `npm test`** — expected: PASS.
- [ ] **Step 5: Commit** `Pastilles : unité, seuil, couleur des uniques, placement`.

### Task 6: Détection de mouvement

**Files:**
- Create: `src/core/motion.js`
- Test: `test/motion.test.js`

**Interfaces:**
- Produces:
  - `thumbnail(gray, width, height, tw = 160, th = 90) → Uint8Array` (moyenne par bloc)
  - `createMotionGate({threshold = 6, stableFrames = 2}) → {push(thumb, masks = []) → 'moving'|'settling'|'stable'}` ; `masks` en coordonnées de la vignette ; écart = moyenne des différences absolues hors masques

- [ ] **Step 1: Write the failing tests** : « identical frames become stable after 2 frames », « a camera shift is motion » (image décalée de 8 px), « a small local change stays stable » (un carré 4 × 4 change), « masked regions are ignored » (grande zone changée mais masquée).
- [ ] **Step 2: Run** — expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`** — expected: PASS.
- [ ] **Step 5: Commit** `Détection de mouvement sur des vignettes`.

### Task 7: Programme d'aide (jeu au premier plan, lecture de texte)

**Files:**
- Create: `src/main/screen-helper.ps1`, `src/main/screen-helper.js`
- Create: `test/fixtures/screens/labels.gray.gz`, `test/fixtures/screens/labels.json` (image brute en niveaux de gris de quelques étiquettes, largeur, hauteur, noms attendus)
- Create: `test/fixtures/screens/scene.png` (scène dessinée de 1280 × 720 avec étiquettes empilables, unique, rare et bon marché, pour l'essai de bout en bout de la Task 8)
- Test: `test/screen-helper.test.js`

**Interfaces:**
- Produces:
  - protocole : une requête JSON par ligne `{id, cmd: 'game'}` → `{id, isGame, x, y, w, h}` ; `{id, cmd: 'ocr', file, w, h}` → `{id, lines: [{text, words: [[t, x, y, w, h]]}], ms}` ; erreur → `{id, error}` ; au démarrage `{ready: true, lang}`
  - `parseHelperLine(line) → object | null` (null si ce n'est pas du JSON)
  - `class ScreenHelper { start() → Promise<{lang}>; game() → Promise<{isGame, x, y, w, h}>; ocr(gray: Uint8Array, w, h) → Promise<{lines, ms}>; stop() }` : un seul fichier temporaire `cache/frame.gray`, réécrit à chaque lecture et effacé par `stop()` ; délai de 5 s par requête ; relance au plus une fois par minute.

- [ ] **Step 1: Write the failing tests** : « garbage lines are skipped » (`parseHelperLine('WARNING: x')` est `null`) ; « reads the labels of the fixture image » (Windows seulement, `skip` ailleurs : les noms attendus sont retrouvés par `findNames`) ; « game() answers without a title ».
- [ ] **Step 2: Run** — expected: FAIL.
- [ ] **Step 3: Implement** the script from the spike (`Gray8`, anglais si installé sinon langue de l'utilisateur ; caractères de contrôle retirés avant `ConvertTo-Json` ; la comparaison du titre — « Path of Exile 2 » — et du nom de l'exécutable — `PathOfExile*` — se fait dans le script) and the Node wrapper (`powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File …`, `windowsHide`).
- [ ] **Step 4: Run `npm test`** — expected: PASS.
- [ ] **Step 5: Commit** `Programme d'aide : jeu au premier plan et lecture de texte de Windows`.

### Task 8: Capture, couche des pastilles et orchestration

**Files:**
- Create: `src/renderer/capture.html`, `src/renderer/capture.js`, `src/main/preload-capture.cjs`
- Create: `src/renderer/badges.html`, `src/renderer/badges.js`, `src/renderer/badges.css`, `src/main/preload-badges.cjs`
- Create: `src/main/screen-prices.js`
- Modify: `src/main/main.js` (menu « Prix à l'écran », « Prix affichés à partir de », « Enregistrer une image dans 5 s » ; démarrage et arrêt)

**Interfaces:**
- Consumes: Tasks 1, 4, 5, 6, 7
- Produces:
  - capture → main : `frame-ready {gray, rgba, width, height}` (seulement aux moments de lecture) et `motion 'moving'` ; main → capture : `start {sourceId, maxFps: 10}`, `stop`, `masks [...]`
  - main → pastilles : `badges [{x, y, h, text, unit}]` (pixels logiques de la fenêtre), `icons {div, ex}` (adresses de données)
  - `createScreenPrices({helper, getMarket, getSettings, capture, badges, log}) → {start(), stop(), setEnabled(bool)}` : interroge `game()` chaque seconde ; démarre ou arrête le flux ; lit au plus une fois par seconde ; efface les pastilles au mouvement et à la perte du premier plan ; si le programme d'aide ne démarre pas, coupe les prix à l'écran et le dit dans une bulle
  - mode d'essai : `POE2_PRIX_SCREEN_TEST=<png>` remplace la capture par cette image (via `nativeImage`), sans vérifier le premier plan ; avec `POE2_PRIX_CAPTURE=<png>`, la couche affiche l'image en fond, l'enregistre avec les pastilles, puis l'outil quitte.

- [ ] **Step 1: Implement the capture window** (cachée, `backgroundThrottling: false`, `getUserMedia` avec `chromeMediaSource: 'desktop'`, `MediaStreamTrackProcessor`, plan Y via `VideoFrame.copyTo` au format I420, copie RGBA seulement au moment d'une lecture, recadrage sur la zone du jeu).
- [ ] **Step 2: Implement the badge window** (transparente, `focusable: false`, `setIgnoreMouseEvents(true)`, `setAlwaysOnTop(true, 'screen-saver')`, `setContentProtection(true)`, `showInactive()`, CSP sans script externe).
- [ ] **Step 3: Implement `screen-prices.js`** and wire it in `main.js`. Icons: download the `icons` addresses once into `cache/icons/`.
- [ ] **Step 4: Run the end-to-end check without the game**

Run: `POE2_PRIX_SCREEN_TEST=test/fixtures/screens/scene.png POE2_PRIX_CAPTURE=<scratch>/badges.png npm start`
Expected: the PNG shows the scene with a badge beside each priced label, none beside the rare, and the app quits.

- [ ] **Step 5: Run `npm test`** — expected: PASS.
- [ ] **Step 6: Commit** `Prix à l'écran : capture quand le jeu est devant, pastilles par-dessus`.

### Task 9: README, essai en jeu, envoi

**Files:**
- Modify: `README.md` (le filtre : choix du filtre de base, rechargement en jeu ; les prix à l'écran : mode « Plein écran fenêtré », ce qui est lu et quand, seuil, calibrage ; la lecture de texte en anglais, facultative ; le risque accepté)

- [ ] **Step 1: Write the README sections.** Nico vérifie en jeu : pastilles visibles, aucune bordure jaune autour de l'écran (sinon ajouter `--disable-features=WebRtcAllowWgcScreenCapturer`), aucune baisse d'images par seconde sensible.
- [ ] **Step 2: Run `npm test`** — expected: PASS.
- [ ] **Step 3: Commit** `README : filtre de marché et prix à l'écran`, **then push** `origin main`.
