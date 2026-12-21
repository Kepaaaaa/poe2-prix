# Outil de prix pour Path of Exile 2 : conception

Date : 21 décembre 2026. Projet personnel de Nico, sous Windows, dans `D:\POE2 - Outil`.

## Intention

En jeu, Nico survole un objet et fait Ctrl+C. En quelques secondes, une petite fenêtre
apparaît près de la souris, avec ce que valent des objets comparables sur le marché :
la fourchette, la médiane et quelques annonces. Le but est de savoir vite si un objet
vaut la peine d'être vendu, et à quel prix, sans quitter le jeu ni ouvrir le site
d'échange.

## Décidé avec Nico

- **Forme** : une fenêtre en surimpression, toujours au premier plan, qui apparaît près de
  la souris à chaque copie d'objet.
- **Ligue par défaut** : `Conquerors of Wraeclast` (softcore en cours), modifiable dans les
  réglages.
- **Comparaison des objets rares** : par fourchettes. Mêmes modificateurs, chacun au moins
  à 85 % de la valeur de l'objet. Le pourcentage est réglable, et la fenêtre permet de
  décocher un modificateur puis de relancer la recherche.
- **Technique** : Electron (Node.js 24, déjà installé sur le poste).
- **Langue du client** : anglais. Le texte copié correspond aux libellés de l'API d'échange.
- **Dossier** : `D:\POE2 - Outil`, avec son propre dépôt git. Rien dans `D:\Kampo`.

## Objectifs

1. Une copie d'objet donne une estimation lisible en moins de 5 secondes quand les
   limites de débit le permettent. Sinon, la fenêtre affiche le temps d'attente.
2. Les limites de débit de l'API d'échange sont lues dans ses en-têtes et respectées :
   le client attend avant d'atteindre une limite, et n'envoie jamais de rafale.
3. L'analyse du texte copié est testée sur des objets réels : armes, armures, bijoux,
   gemmes et monnaie.
4. Un README explique comment installer et lancer l'outil.

## Non-objectifs (version 1)

- Pas d'envoi de message au vendeur ni d'achat : l'outil affiche, il n'agit pas.
- Pas de client du jeu en français (la traduction des libellés viendra plus tard s'il le faut).
- Pas d'historique des prix, de graphique ni d'installeur : on lance l'outil par `npm start`.
- Pas d'estimation « intelligente » par modèle statistique : seulement des annonces réelles.

## Anti-objectifs : ce qui ferait échouer l'outil même s'il marche

- **Enfreindre les conditions de GGG.** L'outil ne lit jamais la mémoire du jeu, n'envoie
  aucune touche ni aucun clic au jeu, et n'automatise aucun échange. Il ne lit que le
  presse-papiers, après un Ctrl+C fait par le joueur.
- **Se faire limiter ou bannir l'adresse IP** par l'API d'échange. Mieux vaut attendre
  dix secondes que d'envoyer une requête de trop.
- **Gêner le jeu** : l'outil ne vole pas le focus pendant le combat, ne consomme
  presque pas de processeur au repos, et une copie qui n'est pas un objet n'ouvre rien.
- **Stocker le cookie de session de Nico (`POESESSID`).** L'API de recherche répond sans
  compte, et c'est ce qu'on utilise.

## Ce que l'API a montré (essais du 21 décembre 2026)

- `GET https://www.pathofexile.com/api/trade2/data/leagues` répond sans compte. Il y a
  quatre ligues PoE2 : `Conquerors of Wraeclast`, `HC Conquerors of Wraeclast`,
  `Standard`, `Hardcore`.
- `GET /api/trade2/data/stats` (983 Ko) contient les libellés des modificateurs, par groupe :
  `explicit`, `implicit`, `rune` (augment), `enchant`, `crafted`, `fractured`,
  `desecrated`, `pseudo`, `skill`, `sanctum`. Les libellés utilisent `#` pour les nombres
  (`# to maximum Life`), et certains portent un suffixe `(Local)` pour les armes et armures.
  `/data/items`, `/data/static` (identifiants des monnaies) et `/data/filters` existent aussi.
- `POST /api/trade2/search/poe2/{ligue}` renvoie un `id` de requête, un `total` et jusqu'à
  100 identifiants d'annonces. En-têtes :
  `X-Rate-Limit-Policy: trade-search-request-limit`, `X-Rate-Limit-Rules: Ip`,
  `X-Rate-Limit-Ip: 5:10:60,15:60:300,30:300:1800,600:21600:3600`, et
  `X-Rate-Limit-Ip-State: 1:10:0,…`. Chaque règle s'écrit
  `requêtes max:fenêtre en secondes:pénalité en secondes`. L'état s'écrit
  `requêtes faites:fenêtre:pénalité restante`.
  Autrement dit, **5 recherches par 10 s, 15 par minute et 30 par 5 minutes**.
- `GET /api/trade2/fetch/{id1,…,id10}?query={id}&realm=poe2` renvoie au plus 10 annonces.
  Sa politique est séparée : `trade-fetch-request-limit`,
  `12:4:10,16:12:300,50:300:300,1000:21600:1800`.
- Une annonce porte `listing.price` (`{"type":"~price","amount":1,"currency":"aug"}`),
  `listing.indexed`, `listing.account.online`, et `item.explicitMods` avec les paliers
  et les fourchettes de chaque modificateur. Les prix sont dans plusieurs monnaies
  (`aug`, `exalted`, `chaos`, `divine`…).
- poe.ninja publie les cours de la ligue :
  `GET https://poe.ninja/poe2/api/economy/exchange/current/overview?league=…&type=Currency`
  donne la valeur de chaque monnaie en Divine Orbs (`primaryValue`), avec les mêmes
  identifiants que l'API d'échange (`alch`, `exalted`…), et le taux exalted/divine.

## Approches considérées

| Approche | Pour | Contre |
|---|---|---|
| **Electron (choisie par Nico)** | Interface HTML et CSS, fenêtre transparente toujours au premier plan, presse-papiers et position de la souris disponibles directement, comme les outils de prix connus de la communauté. | Environ 150 Mo de dépendances, et une centaine de Mo de mémoire pendant le jeu. |
| Python + tkinter | Rien à installer, code court. | Interface plus sobre, fenêtre transparente moins propre sous Windows. |
| C# / WPF | Natif et très léger. | Il faut installer le SDK .NET, et le code est plus long. |

## Conception

### Vue d'ensemble

```
Ctrl+C en jeu
   │
   ▼
[surveillance du presse-papiers]  (processus principal d'Electron, toutes les 250 ms)
   │ texte qui commence par « Item Class: »
   ▼
[analyse du texte] ──► objet structuré (classe, rareté, nom, base, propriétés, modificateurs)
   ▼
[correspondance des modificateurs] ──► identifiants de l'API (explicit.stat_…)
   ▼
[construction de la requête] ──► corps de la recherche selon la nature de l'objet
   ▼
[client de l'API, file d'attente et limites]  ──► recherche, puis 1 ou 2 lectures de 10 annonces
   ▼
[conversion et statistiques] ──► prix ramenés en exalted (ou divine), fourchette, médiane
   ▼
[fenêtre en surimpression]  (près de la souris, Échap ou clic ailleurs pour fermer)
```

Tout le code métier (analyse, correspondance, requête, limites, statistiques) vit dans des
modules Node sans dépendance à Electron, pour être testé par `node --test`.

### Détection de la copie

- Le processus principal lit `clipboard.readText()` toutes les 250 ms et compare au texte
  précédent. Electron n'a pas d'événement de changement du presse-papiers sous Windows, et
  cette lecture coûte presque rien.
- Seul un texte qui commence par `Item Class:` déclenche quelque chose. Les autres copies
  sont ignorées en silence.
- Les deux formats du jeu sont acceptés : Ctrl+C (simple) et Ctrl+Alt+C (avancé, avec les
  lignes `{ Prefix Modifier "…" (Tier: n) }` et les fourchettes entre parenthèses).

### Analyse du texte copié

Le texte est découpé en sections par les lignes `--------`. On en tire :

- l'en-tête : `Item Class`, `Rarity`, le nom et la base (une seule ligne pour un objet
  normal, magique ou une monnaie) ;
- les propriétés : `Quality`, `Physical Damage`, `Armour`, `Evasion Rating`,
  `Energy Shield`, `Level` des gemmes, `Stack Size`, `Waystone Tier`… ;
- `Item Level`, `Requirements`, `Sockets` ;
- les modificateurs, avec leur origine lue dans le suffixe : `(implicit)`, `(rune)`,
  `(enchant)`, `(crafted)`, `(desecrated)`, `(fractured)`, sinon explicite ;
- les états : `Corrupted`, `Unidentified`, `Mirrored`.

Les libellés entre crochets du format avancé (`[Evasion]`, `[Resistances|Lightning Resistance]`)
sont ramenés au texte affiché.

### Correspondance des modificateurs

- `stats.json` est téléchargé au premier lancement, gardé dans le dossier de données de
  l'application et rafraîchi une fois par jour.
- Chaque ligne de modificateur est normalisée : les nombres deviennent `#`, le `+` de tête
  disparaît, les espaces sont réduites. Puis on cherche le libellé exact dans le groupe
  de son origine.
- Les variantes `(Local)` sont préférées sur une arme ou une armure, et écartées sur un bijou.
- `reduced` et `increased` : si seul le libellé `increased` existe, la valeur est inversée.
- « Adds # to # Fire Damage » : la valeur comparée est la moyenne des deux nombres, comme
  sur le site d'échange.
- Un modificateur introuvable reste affiché, grisé, et ne compte pas dans la recherche.

### Construction de la recherche, selon la nature de l'objet

Toutes les recherches demandent des vendeurs en ligne (`status: online`) et le tri par
prix croissant.

- **Unique** : nom et base, et `corrupted` si l'objet l'est.
- **Rare ou magique identifié** : la catégorie de l'objet (`accessory.ring`,
  `weapon.bow`…), et chaque modificateur avec un minimum de 85 % de sa valeur, arrondi
  vers le bas. Pour une arme ou une armure, on ajoute la valeur la plus déterminante
  (dégâts physiques par seconde, ou armure, évasion et bouclier d'énergie) au même
  pourcentage. La base exacte n'est pas filtrée, mais une case permet de la fixer.
- **Non identifié ou normal** : la base, et le niveau d'objet minimum.
- **Gemme** : le nom, le niveau de gemme minimum et la qualité minimum.
- **Monnaie et objets empilables** (orbes, runes, âmes, présages, fragments) : pas de
  recherche sur l'API d'échange. La valeur vient de poe.ninja, multipliée par la taille de
  la pile, ce qui épargne les limites de débit.
- **Waystone ou tablette** : la base, le palier et les modificateurs, comme un rare.

Ajouté après l'essai réel du 21 décembre 2026, où un anneau à six modificateurs et un
plastron ne trouvaient aucune annonce :

- Sont proposés mais **décochés d'office** : l'implicite d'une arme ou d'une armure (il vient
  avec la base, qui n'est pas fixée), les modificateurs de remplissage (rayon de lumière,
  seuil d'étourdissement, exigences d'attributs), les dégâts locaux d'une arme (déjà
  comptés par le DPS), les runes et les compétences accordées.
- **Seconde recherche, une seule** : si aucune annonce n'a tous les critères cochés, le
  client relance une fois en demandant N-1 des N modificateurs (groupe `count` de l'API).
  La fenêtre le dit : « Aucune annonce avec tous les critères. Ici, au moins 4 des 5
  modificateurs cochés. » Jamais de troisième recherche.
- Une valeur de 1 garde un minimum de 1 (« une flèche supplémentaire » à 85 % donnerait 0).

### Client de l'API et limites de débit

- Une file d'attente par politique (`trade-search-request-limit`,
  `trade-fetch-request-limit`) et **une seule requête en vol à la fois**.
- Après chaque réponse, le client lit `X-Rate-Limit-Rules`, puis pour chaque règle
  `X-Rate-Limit-{règle}` et `X-Rate-Limit-{règle}-State`, et garde, par fenêtre, le maximum
  et le compte annoncé par le serveur.
- Avant chaque envoi, il compte aussi ses propres envois des N dernières secondes. Si une
  fenêtre serait pleine, il attend que la plus ancienne requête en sorte, avec une marge
  d'une requête sous chaque maximum. Avant la toute première réponse, il applique les
  valeurs observées le 21 décembre, inscrites dans le code.
- Un `429` ou une pénalité en cours (troisième nombre de l'état non nul) : le client
  attend `Retry-After` ou la pénalité, sans rien renvoyer entre-temps, et la fenêtre
  affiche le compte à rebours.
- Une nouvelle copie pendant une attente remplace la recherche en attente : seule la
  dernière compte.
- Un même objet recopié dans les 5 minutes reprend le résultat en mémoire.
- En-tête `User-Agent: poe2-prix/0.1`. GGG demande qu'un outil donne un contact dans cet
  en-tête : le réglage `contact` est vide par défaut et n'est ajouté que si Nico le remplit.

### Prix et statistiques

- On lit les 20 premières annonces, en deux lectures de 10.
- Chaque prix est converti en Divine Orbs par les cours de poe.ninja, rafraîchis toutes les
  30 minutes. L'affichage choisit l'unité : exalted sous 1 divine, divine au-delà.
- La fourchette va du prix le plus bas au plus haut des annonces lues. La médiane est celle
  des 20 annonces. Avec moins de 5 annonces, la fenêtre le signale : l'estimation est fragile.
- Les annonces dans une monnaie que poe.ninja ne connaît pas sont listées, mais exclues
  des statistiques.

### Fenêtre en surimpression

Une fenêtre sans bordure, transparente autour du cadre, toujours au premier plan, placée
près de la souris et gardée dans l'écran. Elle prend le focus à l'ouverture (sans quoi
Échap irait au jeu et ouvrirait son menu), et se ferme avec Échap, par la croix, ou dès
qu'on clique dans le jeu. Le joueur vient de faire Ctrl+C dans son inventaire, donc perdre
le focus du jeu une seconde ne gêne pas. Elle se ferme aussi quand la souris s'en éloigne de plus de
150 pixels, vers l'objet suivant ou le jeu.

Limite connue : recopier exactement le même objet ne change pas le presse-papiers, donc ne
rouvre pas la fenêtre. L'icône près de l'horloge offre « Revoir le dernier objet ».
L'outil n'écrit jamais dans le presse-papiers pour contourner cette limite.

```
┌ Gale Coil, Sapphire Ring (rare) ───────────────── × ┐
│ 20 annonces lues sur 143                             │
│ Médiane 3 ex      Fourchette 1 ex à 12 ex            │
│ ☑ +69 to Evasion Rating                  ≥ 58        │
│ ☑ +30% to Lightning Resistance           ≥ 25        │
│ ☐ Gain 10 Mana per enemy killed          ≥ 8         │
│ Minimum [85] %                         [Relancer]    │
│ 1 ex     il y a 3 h    VendeurA                      │
│ 2 ex     il y a 1 j    …                             │
│ (5 annonces)                                         │
└ Conquerors of Wraeclast · API prête ────────────────┘
```

Le nom du vendeur ne prend pas de colonne : il apparaît au survol de la ligne.

Pendant une attente : « Limite de l'API, recherche dans 7 s ». En cas d'erreur réseau :
un message court et le bouton « Relancer ».

Une icône près de l'horloge donne accès aux réglages (ligue, pourcentage, contact,
enregistrement des copies) et à « Quitter ».

### Réglages

Un fichier `settings.json` dans le dossier de données de l'application (`%APPDATA%\poe2-prix`) :
ligue, pourcentage minimum (85), contact, enregistrement des copies (désactivé par défaut).

### Tests

- `node --test`, sans bibliothèque de test externe.
- Des textes d'objets réels dans `test/fixtures/` : au moins une arme, une armure, un
  bijou, une gemme et une monnaie, chacun en format simple et avancé quand c'est possible.
- Pour constituer ces fichiers, le réglage « enregistrer les copies » écrit chaque texte
  copié dans `samples/` : Nico joue, copie quelques objets, et on en fait des tests.
- Le limiteur de débit est testé avec une horloge simulée : aucun envoi au-delà d'une
  fenêtre, attente après un `429`, et remplacement de la recherche en attente.
- Correspondance et construction de requête testées sur les fichiers réels, contre un
  extrait de `stats.json` gardé dans les tests.

### Lancement

`npm install`, puis `npm start`. Un `lancer.bat` à la racine pour un raccourci sur le bureau.

## Laissé au constructeur

- Le style exact de la fenêtre (couleurs, police), tant qu'elle reste lisible sur le jeu.
- La structure des fichiers et le découpage en modules.
- Les catégories de l'API pour chaque `Item Class` (table à tirer de `/data/filters`).

## À fournir par Nico

- Des copies réelles d'objets (Ctrl+C et Ctrl+Alt+C) : une arme, une armure, un bijou, une
  gemme, une monnaie, et si possible un unique et une waystone. Sans elles, les tests
  partent de textes reconstitués depuis des annonces réelles, marqués comme tels, et
  l'objectif 3 n'est pas atteint.
