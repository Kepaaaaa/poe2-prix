# Prix à l'écran : conception

Date : 21 décembre 2026. Suite de l'outil de prix (`2026-12-21-poe2-prix-design.md`), même
dépôt, même application Electron.

## Intention

Quand des objets tombent au sol, Nico veut voir leur prix sans rien faire : un nombre et
l'icône de la monnaie, écrits en grand à côté du nom de l'objet. Le but est de savoir d'un
coup d'œil ce qui vaut la peine d'être ramassé et vendu. En complément, un filtre d'objets
basé sur le marché colore les étiquettes selon leur valeur.

## Décidé avec Nico

- **Approche A** (choisie le 21 décembre 2026, « Oui, partez sur A ») : un filtre de marché,
  plus des prix écrits par-dessus le jeu, à côté des étiquettes.
- **Lire l'écran est accepté.** Nico sait que GGG n'a pas de règle publique sur les outils
  qui lisent l'écran et ne garantit aucun outil tiers, et il accepte ce risque pour son compte.
- **Deux temps** : d'abord le filtre (aucun risque), puis les prix à l'écran.
- **Allure** (maquette montrée le 21 décembre) : une pastille sombre à droite de l'étiquette,
  avec le nombre en grand et l'icône de la monnaie. Paliers de couleur du filtre :
  blanc et rouge pour 1 div et plus, orange de 20 ex à 1 div, jaune de 2 à 20 ex.
- **Les rares restent sur Ctrl+C.** La fenêtre actuelle ne change pas.
- **L'application de builds** est un projet à part, pour plus tard.

## Ce que les essais ont montré (21 décembre 2026, sur le PC de Nico)

- **Capture** : un flux vidéo de l'écran entier (2560 × 1440) via `getUserMedia` donne
  22 images par seconde. Les images arrivent en I420 : le plan Y (luminance) est déjà une
  image en niveaux de gris. La conversion d'une image en RGBA prend 4 ms.
- **Lecture de texte** : le moteur OCR intégré à Windows (`Windows.Media.Ocr`) est installé
  en français seulement. Sur une scène dessinée avec 10 étiquettes, il en lit 10 sur 10, en
  majuscules (les étiquettes sont en petites capitales). Une image en niveaux de gris de
  2560 × 1392 se lit en 49 ms. En couleurs, c'est 99 ms, avec une faute de plus.
- **Programme d'aide** : un PowerShell lancé une fois et qui reste ouvert répond aux
  demandes ligne par ligne. Il est prêt en 0,6 s. Il sait aussi donner la fenêtre au premier
  plan. Point à corriger : PowerShell 5.1 laisse passer des caractères de contrôle dans son
  JSON, et ces caractères doivent être retirés avant l'envoi.
- **Fenêtres de l'outil dans la capture** : des fenêtres de test au premier plan
  n'apparaissaient pas dans une capture de l'écran. La cause n'est pas établie : le jeu en
  plein écran exclusif, ou une capture qui exclut les fenêtres de l'application elle-même.
  Les pastilles ne doivent donc pas compter sur leur absence de l'image (voir 5).
- **Prix** : poe.ninja donne les objets empilables via
  `/poe2/api/economy/exchange/current/overview?league=…&type=…`
  (les 14 types déjà lus par `ninja.js`). Les uniques viennent de
  `/poe2/api/economy/stash/current/item/overview?league=…&type=…`, avec les types
  `UniqueWeapons`, `UniqueArmours`, `UniqueAccessories`, `UniqueFlasks`, `UniqueJewels`,
  `UniqueCharms` et `UniqueTablets` (`UniqueRelics` répond 404). Chaque ligne a `name`,
  `baseType`, `primaryValue` (en divines, comme le dit `core.primary`), `listingCount` et
  `corrupted`. Exemple : « Shrine Sceptre » porte quatre uniques, de 0,19 à 0,66 div.
- **Au sol**, les uniques sont non identifiés : l'étiquette ne montre que la base, dans la
  couleur des uniques. Les objets magiques et rares aussi, dans leur couleur. La même base
  peut donc être blanche, bleue, jaune ou orange.

## Objectifs

1. **Filtre de marché** : un fichier `.filter` dont les couleurs, tailles, sons, rayons et
   icônes de minicarte suivent les prix de poe.ninja. Le filtre que Nico utilise déjà
   s'applique à tout le reste.
2. **Prix à l'écran** : quand le jeu est au premier plan et que l'image est stable, une
   pastille avec le prix apparaît à côté de chaque étiquette reconnue, en moins d'une
   demi-seconde.
3. **Couverture** : prix exact pour les objets empilables connus de poe.ninja (monnaies,
   fragments, runes, essences, noyaux d'âme, idoles, présages, gemmes non taillées…).
   Fourchette par base pour les uniques non identifiés. Rien pour les rares, les magiques et
   les objets normaux.
4. **Automatique** : aucune touche à presser pendant le jeu.

## Non-objectifs

- Prix des rares au sol (impossible : leurs modificateurs ne se voient pas).
- Suivre les étiquettes pendant que la caméra bouge : les pastilles disparaissent et
  reviennent quand l'image est stable.
- Prix sur les infobulles de l'inventaire ou du coffre. Une infobulle dont le nom est connu
  recevra quand même une pastille, mais ce n'est pas un but.
- Plein écran exclusif : il faut le mode « Plein écran fenêtré » du jeu.
- Mise à jour du filtre pendant le jeu : le jeu ne recharge pas un filtre tout seul.

## Anti-objectifs

- **Agir sur le jeu** : aucune lecture de la mémoire, aucune touche, aucun clic, aucune
  automatisation des échanges. L'outil regarde l'écran, comme un logiciel de diffusion.
- **Gêner le jeu** : la couche des pastilles ne prend jamais le focus et laisse passer tous
  les clics. Aucune lecture de texte pendant que l'image bouge. Le processeur reste
  discret : au plus trois lectures par seconde.
- **Lire autre chose que le jeu** : l'écran n'est capturé que lorsque la fenêtre du jeu est
  au premier plan. Le flux est arrêté dès qu'elle ne l'est plus. Aucune image n'est gardée,
  sauf celles que Nico demande pour les réglages.
- **Un prix faux affiché avec assurance** : un nom mal lu ou douteux n'a pas de pastille.
  Une base d'équipement n'a de pastille que si l'étiquette a la couleur des uniques.

## Contraintes

- Windows 11, Electron 45, Node 24, aucune dépendance npm nouvelle, aucun outil de
  compilation (pas de module natif). Les appels Windows passent par PowerShell 5.1.
- Le titre de la fenêtre au premier plan est une donnée privée : le programme d'aide la
  compare lui-même et ne renvoie que « c'est le jeu » ou non, avec sa position. Rien ne
  journalise ce titre.
- Données de poe.ninja relues au plus toutes les 30 minutes, comme aujourd'hui.

## Approches considérées

- **A. Filtre de marché et prix à l'écran** (choisie) : fait exactement ce que Nico décrit.
  Le filtre aide la lecture, car les étiquettes des objets chers sont plus grandes et la
  couleur des uniques est garantie. Coût : un peu de processeur, et le risque accepté.
- **B. Filtre seul** : aucun risque, rien ne tourne pendant le jeu, mais pas de nombre.
- **C. Prix sur une touche** : comme A, mais seulement quand Nico appuie sur une touche.
  Moins de calcul, mais ce n'est plus automatique, et c'est justement ce qu'il veut.

## Conception

### 1. Prix du marché

`ninja.js` gagne la lecture des uniques. Un « marché » réunit :

- les objets empilables, par nom, avec leur valeur en divines (le carnet actuel) ;
- les uniques, regroupés par `baseType`, avec le minimum et le maximum de `primaryValue`.
  Les lignes corrompues sont écartées, car un unique non identifié au sol ne l'est pas.
  Les lignes avec trop peu d'annonces aussi (seuil au choix du constructeur, 3 par défaut).
- le taux exalts par divine.

Les noms de gemmes de poe.ninja portent le niveau, par exemple
« Uncut Skill Gem (Level 20) » : le marché garde aussi la base (« Uncut Skill Gem ») et le
niveau, pour le filtre.

### 2. Filtre de marché

- **Fichier** : `poe2-prix.filter`, dans le dossier des filtres du jeu,
  `<Documents>\My Games\Path of Exile 2` (`app.getPath('documents')` gère OneDrive).
  Écriture atomique (fichier temporaire puis renommage).
- **Contenu** : nos blocs d'abord, puis, recopié à la suite, le filtre de base choisi par
  Nico dans le menu (aucun par défaut). Le premier bloc qui correspond l'emporte : nos blocs
  décident pour les objets chers, son filtre pour tout le reste. En tête, un commentaire
  avec la date, la ligue, et « fichier réécrit par poe2-prix, ne pas modifier ».
- **Paliers** (valeur de l'objet, ou maximum de la fourchette pour une base d'unique) :

  | Palier | Seuil | Étiquette (texte, fond, bord) | Taille | Effets |
  | --- | --- | --- | --- | --- |
  | haut | 1 div et plus | rouge 200 20 30, blanc, rouge | 45 | son 6 à 300, rayon rouge, étoile rouge sur la minicarte |
  | fort | 20 ex à 1 div | blanc, orange 217 101 28, orange clair | 42 | son 2 à 200, rayon orange temporaire, cercle orange |
  | moyen | 2 à 20 ex | brun foncé 58 42 0, jaune 227 193 78, jaune pâle | 38 | aucun |
  | — | moins de 2 ex | pas de bloc : le filtre de base décide | — | — |

  Les uniques gardent toujours le texte couleur unique, 175 96 37, que la lecture de
  l'écran utilise. Seuls leur fond, leur bord et leurs effets suivent le palier : blanc pour
  « haut », brun très foncé pour « fort », noir pour « moyen ».
- **Blocs** : `Show`, `BaseType ==` avec la liste des noms du palier, `Rarity Unique` pour
  les bases d'uniques, et `ItemLevel ==` pour les gemmes non taillées.
- **Quand** : au démarrage, une fois le marché chargé, puis sur « Mettre à jour le filtre »
  dans le menu. Une bulle rappelle qu'il faut le recharger en jeu, dans les options du
  filtre d'objets.

### 3. Lecture de l'écran

- **Programme d'aide** (`src/main/screen-helper.ps1`), lancé une fois, caché, qui répond
  ligne par ligne en JSON. Il a deux commandes :
  - `game` : la fenêtre au premier plan est-elle celle du jeu (titre « Path of Exile 2 »,
    ou exécutable dont le nom commence par `PathOfExile`) ? Si oui, il donne sa zone
    cliente en pixels d'écran.
  - `ocr` : il lit une image brute en niveaux de gris (fichier, largeur, hauteur) et rend
    les lignes avec, pour chaque mot, son texte et sa boîte. Le moteur est l'anglais s'il
    est installé, sinon la langue de l'utilisateur.

  S'il meurt, il est relancé, au plus une fois par minute. S'il ne démarre pas (PowerShell
  bloqué), les prix à l'écran se coupent et une bulle le dit. Le filtre, lui, marche
  toujours.
- **Jeu au premier plan** : le processus principal pose la question toutes les secondes.
  Quand le jeu passe au premier plan, la fenêtre de capture démarre le flux de l'écran qui
  contient le jeu. Quand il n'y est plus, le flux s'arrête et les pastilles disparaissent.
- **Fenêtre de capture** (cachée) : `getUserMedia` sur l'écran, 10 images par seconde au
  plus, lues par `MediaStreamTrackProcessor`. Pour chaque image :
  1. une vignette 160 × 90 du plan Y, comparée à la précédente. Les zones des pastilles
     affichées sont masquées, pour qu'elles ne passent pas pour un mouvement ;
  2. si l'écart moyen dépasse le seuil, l'image bouge : les pastilles s'effacent ;
  3. si l'image est stable depuis 2 images et qu'aucune lecture n'est en cours, le plan Y
     de l'image (déjà en niveaux de gris) part en lecture, et une copie RGBA est gardée
     pour lire les couleurs des étiquettes ;
  4. tant que l'image reste stable, une nouvelle lecture a lieu au plus une fois par
     seconde, pour voir les objets qui viennent de tomber.

  Seule la zone cliente du jeu est lue. Les boîtes rendues par la lecture sont en pixels
  physiques de l'écran : la couche des pastilles les convertit avec le facteur d'échelle de
  l'écran.
- Un réglage de calibrage, « Enregistrer une image dans 5 s », sauve l'image suivante
  dans `samples/` (exclu de git), pour régler les seuils sur de vraies images du jeu.

### 4. Reconnaissance des noms

- **Dictionnaire** : les noms du marché, normalisés (majuscules, apostrophes droites, sans
  ponctuation, espaces simples). Chaque entrée sait si c'est un objet empilable ou une base
  d'unique.
- **Une ligne lue peut contenir plusieurs étiquettes** côte à côte. On parcourt les mots :
  à chaque position, on essaie la plus longue suite de mots qui correspond à un nom, et on
  passe après. Ainsi « GREATER EXALTED ORB » donne « Greater Exalted Orb », et non
  « Exalted Orb ».
- **Tolérance** : distance d'édition au plus 1 pour 8 caractères, et 0 sous 5 caractères.
  Exemple : « GEMCUITER'S PRISM » devient « Gemcutter's Prism ». En cas d'égalité entre deux
  noms, pas de pastille.
- **Bases d'uniques** : acceptées seulement si la couleur du texte de l'étiquette est
  proche de 175 96 37. Cette couleur se lit sur la copie RGBA : on prend les pixels de la
  boîte les plus éloignés de la couleur médiane, qui est celle du fond.
- **Gemmes** : « UNCUT SKILL GEM (LEVEL 19) » correspond au nom complet. Si l'étiquette ne
  montre pas le niveau, pas de pastille, car le prix dépend trop du niveau.

### 5. Affichage des prix

- **Couche des pastilles** : une fenêtre transparente sur l'écran du jeu, sans cadre,
  toujours au premier plan (niveau `screen-saver`), jamais focalisable, qui ignore la
  souris (`setIgnoreMouseEvents(true)`). Elle est protégée contre la capture
  (`setContentProtection(true)`), et en plus la détection de mouvement masque ses zones
  (voir 3).
- **Pastille** : à 8 px à droite de la boîte de la ligne, centrée verticalement, police à
  environ 1,1 fois la hauteur de l'étiquette (18 px au moins). Fond sombre, bord brun, texte
  clair, puis l'icône de la monnaie. Les icônes viennent des adresses `image` de poe.ninja,
  téléchargées une fois dans le cache.
- **Unité** : 1 div et plus, en divines. Sinon en exalts. Moins de 10 : une décimale
  (« 3,3 », « 4,3 »). À partir de 10 : un entier (« 221 »). Pour une fourchette, l'unité
  suit le maximum : « 57–200 » ex.
- **Seuil d'affichage** : 1 ex par défaut. Une fourchette s'affiche si son maximum atteint
  le seuil.
- Les pastilles disparaissent au premier mouvement, quand le jeu quitte le premier plan, ou
  quand une nouvelle lecture les remplace.

### 6. Menu et réglages

Nouveaux réglages : `screenPrices` (vrai), `minBadgeEx` (1), `baseFilter` (vide). Le menu
de l'icône gagne :

- « Prix à l'écran », une case à cocher ;
- « Prix affichés à partir de » : 1 ex, 5 ex, 20 ex ou 1 div ;
- « Filtre de marché » : le filtre de base (liste des `.filter` du dossier, sauf le nôtre,
  ou aucun), « Mettre à jour le filtre », « Ouvrir le dossier des filtres » ;
- « Enregistrer une image dans 5 s ».

### 7. Essais

- **Tests unitaires** (`node --test`) : marché (regroupement des uniques, corrompus
  écartés, niveaux de gemmes), filtre (paliers, guillemets, ordre de nos blocs et du filtre
  de base, gemmes), dictionnaire (fautes de lecture, plusieurs étiquettes sur une ligne,
  noms imbriqués, égalités), détection de mouvement (vignettes synthétiques, masque),
  unités et seuil des pastilles.
- **Test du programme d'aide** (Windows seulement) : une petite image brute de quelques
  étiquettes, dans `test/fixtures/screens/`.
- **Essai de bout en bout sans le jeu** : une variable d'environnement donne une image
  comme source au lieu de l'écran, et l'outil enregistre la scène avec les pastilles en PNG.
  Rien ne s'affiche alors sur l'écran de Nico.
- **En jeu, par Nico** : jeu en « Plein écran fenêtré », objets au sol, puis calibrage avec
  ses images si besoin.

## Laissé au constructeur

- Les seuils exacts (écart de mouvement, tolérance de couleur, nombre d'annonces minimal),
  à régler sur de vraies images.
- La façon de passer l'image au programme d'aide : un fichier temporaire, réécrit à chaque
  lecture et effacé à la sortie, convient.
- Le découpage en fichiers, à condition de garder la règle du projet : le métier dans
  `src/core/` sans Electron et testé, le branchement dans `src/main/`, l'affichage dans
  `src/renderer/`.

## Risques et inconnues

- **Rendu réel des étiquettes** : la police du jeu, les effets derrière les étiquettes et la
  taille du texte peuvent gêner la lecture. C'est la première chose à vérifier, sur des
  images du jeu.
- **Bordure jaune de capture** : si Windows dessine une bordure autour de l'écran capturé
  (capture par Windows.Graphics.Capture), il faut forcer la capture par duplication DXGI
  avec l'option de Chromium `--disable-features=WebRtcAllowWgcScreenCapturer`.
- **Plein écran exclusif** : rien ne s'affiche par-dessus. Le README le dit en premier.
- **Règles de GGG** : zone grise acceptée par Nico. Si GGG publie une règle contraire, la
  case « Prix à l'écran » se décoche et le filtre reste.
