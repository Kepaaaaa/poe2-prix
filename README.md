# PoE2 Prix

Un outil personnel qui donne le prix des objets de Path of Exile 2, sous Windows :

- **Prix d'un objet** : en jeu, survolez un objet et faites **Ctrl+C**. Une petite fenêtre
  s'ouvre près de la souris, avec la médiane et la fourchette des prix d'objets comparables,
  et les cinq annonces les moins chères. Les prix viennent de l'API d'échange officielle de
  GGG ; la monnaie et les objets empilables sont estimés par les cours de poe.ninja, sans
  recherche sur le site d'échange.
- **Filtre de marché** : un filtre d'objets dont les couleurs, les tailles, les sons et les
  rayons suivent les cours de poe.ninja, aux styles de NeverSink, placé devant votre filtre
  habituel.
- **Prix à l'écran** : quand des objets tombent, une pastille avec leur prix s'affiche à côté
  de leur nom, sans rien presser.

## Installation

Il faut [Node.js](https://nodejs.org/) 20 ou plus récent.

```powershell
npm install
```

Si `npm install` n'a pas téléchargé Electron (le dossier `node_modules\electron\dist` est
absent), lancez :

```powershell
node node_modules/electron/install.js
```

## Lancement

```powershell
npm start
```

ou double-cliquez sur `lancer.bat`. L'outil se loge près de l'horloge (une pièce dorée),
surveille le presse-papiers et écrit le filtre de marché. Laissez le jeu en **plein écran
fenêtré** : rien ne peut s'afficher par-dessus le plein écran exclusif, ni la fenêtre des
prix, ni les pastilles.

Le client du jeu doit être en **anglais** : l'outil lit les noms anglais des objets.

## Prix d'un objet

- **Ctrl+C** sur un objet : la fenêtre s'ouvre et cherche.
- **Ctrl+Alt+C** marche aussi, et donne les paliers des modificateurs.
- Cochez ou décochez des critères, changez le minimum (85 % de la valeur de l'objet par
  défaut), puis **Relancer** (ou Entrée).
- **Voir sur le site** ouvre la même recherche sur le site d'échange.
- La fenêtre se ferme avec **Échap**, la croix, un clic dans le jeu, ou quand la souris
  s'éloigne.
- Recopier exactement le même objet ne rouvre pas la fenêtre (le presse-papiers n'a pas
  changé) : clic droit sur l'icône, **Revoir le dernier objet**.

Quand aucune annonce n'a tous les critères, l'outil relance une seule fois en demandant tous
les modificateurs cochés sauf un, et le dit dans la fenêtre.

## Filtre de marché

À chaque lancement, l'outil écrit `poe2-prix.filter` dans `Documents\My Games\Path of Exile 2`
avec les cours du moment. Choisissez ce filtre dans les options du jeu.

Les paliers reprennent les styles de NeverSink, son et rayon compris :

| Palier | Prix | Étiquette |
|---|---|---|
| S | 100 ex et plus | la plus grande, rouge sur blanc, son, rayon rouge, étoile rouge sur la minicarte |
| A | de 15 à 100 ex | blanc sur saumon, son, rayon rouge, cercle rouge sur la minicarte |
| B | de 5 à 15 ex | noir sur saumon, son, rayon jaune, cercle jaune |
| C | de 2 à 5 ex | noir sur orange, son, rayon blanc, cercle jaune |

- Un tas compte pour son prix entier : un Chaos Orb seul (11 ex) est en B, un tas de dix en S.
- Un objet ne reçoit un bloc à nous que si son prix le classe plus haut que NeverSink : il
  n'est jamais montré moins fort qu'il ne l'est chez NeverSink. Un objet que NeverSink cache
  réapparaît s'il vaut 2 ex ou plus.
- Au sol, un unique non identifié ne montre que sa base : son palier est celui de l'unique le
  plus cher de cette base, aux styles d'uniques de NeverSink.
- Les gemmes non taillées ont un palier par niveau de gemme.
- Tout le reste vient de votre filtre habituel, recopié tel quel après nos blocs. Au premier
  lancement, l'outil prend celui que le jeu utilise, filtres suivis sur le site compris
  (NeverSink, par exemple) ; si le jeu utilise déjà `poe2-prix`, il prend le filtre modifié
  en dernier, et le dit dans une bulle. Pour en changer : clic droit sur l'icône, **Filtre de
  marché**, **Filtre de base**. Avec **Aucun**, les autres objets s'affichent comme sans
  filtre.
- **Mettre à jour le filtre** le réécrit avec les cours du moment. Le jeu ne relit pas un
  filtre tout seul : rechoisissez-le ensuite dans les options du jeu.
- **Ouvrir le dossier des filtres** ouvre `Documents\My Games\Path of Exile 2`.

Le fichier est réécrit à chaque fois : ne le modifiez pas à la main, modifiez votre filtre de
base.

## Prix à l'écran

Quand la fenêtre du jeu est au premier plan, l'outil regarde la zone du jeu, dix images par
seconde au plus. Une fois par seconde, il lit les noms des étiquettes au sol et pose à côté
de chacune une pastille : le prix et l'icône de la monnaie, en divines à partir de 1 div,
sinon en exalts (« 4,2 », « 221 », « 57–201 » pour une fourchette).

- Les pastilles suivent le décor quand le personnage marche : d'une image à l'autre, l'outil
  mesure de combien la scène a glissé (un peu plus en bas de l'écran qu'en haut, la vue étant
  inclinée), sans compter l'interface qui reste en place (globes, barre de sorts, minicarte,
  liste des quêtes), et déplace chaque pastille d'autant. La lecture continue pendant la
  marche : une lecture faite en route est placée là où le décor est arrivé entre-temps.
- Une pastille relue au même endroit reste telle quelle ; un objet ramassé perd la sienne à
  la lecture suivante.
- Quand l'image change sans que la caméra l'explique (nouvelle zone, écran de chargement,
  inventaire ouvert, grand sort), les pastilles disparaissent et reviennent à la lecture
  suivante.
- La pastille prend les couleurs du palier de son prix, comme l'étiquette du filtre : rouge
  sur blanc avec un halo qui pulse à partir de 100 ex, puis saumon et orange ; sombre sous
  2 ex. Elle apparaît d'un petit bond.
- Ont une pastille : les objets empilables connus de poe.ninja (monnaies, fragments, runes,
  essences, gemmes non taillées…), au prix exact (d'un seul objet), et les uniques non
  identifiés, à la fourchette des uniques de leur base, seulement si l'étiquette a l'allure
  d'un unique (la couleur du jeu, ou un style d'unique de NeverSink).
- N'ont pas de pastille : les rares, les magiques et les objets normaux (leur prix dépend de
  modificateurs qui ne se voient pas au sol : Ctrl+C une fois ramassés), et tout nom mal lu
  ou douteux.
- Les étiquettes doivent être affichées dans le jeu (touche Alt, ou l'option qui les montre
  en permanence).
- Seuil : clic droit sur l'icône, **Prix affichés à partir de** : 1 ex (par défaut), 5 ex,
  20 ex ou 1 div. Pour une fourchette, c'est le haut de la fourchette qui compte.
- **Prix à l'écran** (case à cocher du même menu) les coupe ou les rallume. Le filtre et le
  prix au Ctrl+C n'en dépendent pas.

La lecture passe par le moteur de lecture de texte de Windows, en anglais s'il est installé,
sinon dans la langue de Windows (le français lit bien les noms anglais). Installer l'anglais
est facultatif ; dans un PowerShell lancé en administrateur :

```powershell
Get-WindowsCapability -Online | Where-Object Name -Like 'Language.OCR*en-US*' | Add-WindowsCapability -Online
```

### Calibrage et vérifications en jeu

Les réglages de la lecture ont été faits sur des étiquettes dessinées, pas sur de vraies
images du jeu. Si des pastilles manquent ou se trompent : objets au sol, clic droit sur
l'icône, **Enregistrer une image dans 5 s**, et revenez au jeu. L'image de la zone du jeu
est enregistrée dans le dossier `samples\` du projet (exclu de git) ; elle sert à régler la
lecture.

À vérifier lors du premier essai :

- les pastilles s'affichent à côté des noms ;
- aucune bordure jaune n'entoure l'écran pendant que le jeu est devant. Sinon, lancez l'outil
  ainsi :
  `node_modules\electron\dist\electron.exe . --disable-features=WebRtcAllowWgcScreenCapturer` ;
- le nombre d'images par seconde du jeu ne baisse pas sensiblement.

### Ce qui est lu, et quand

- L'écran n'est capturé que lorsque la fenêtre du jeu est au premier plan ; la capture
  s'arrête au plus une seconde après qu'elle ne l'est plus, et les pastilles disparaissent.
  Le jeu est vérifié de nouveau juste avant et juste après chaque lecture : une image prise
  alors qu'une autre fenêtre est passée devant n'est jamais lue.
- Seule la zone de la fenêtre du jeu est lue.
- Le titre de la fenêtre au premier plan ne sort pas du programme d'aide qui le compare au
  jeu : il n'est ni gardé ni écrit dans un journal.
- Aucune image n'est gardée. L'image en cours de lecture passe par un fichier temporaire,
  réécrit à chaque lecture et effacé à la fermeture de l'outil. Seules les images de
  calibrage que vous demandez sont enregistrées.
- La couche des pastilles ne prend jamais le focus, laisse passer tous les clics, et
  n'apparaît pas dans les captures d'écran : ni sur vos captures, ni dans vos vidéos.
- Journal de diagnostic : lancé avec la variable d'environnement `POE2_PRIX_LOG` (chemin d'un
  fichier), l'outil y note toutes les 5 s le mouvement de l'image (images immobiles,
  déplacées, perdues, vitesse du décor, temps de calcul) et le nombre de lectures ; pour
  chaque lecture, sa durée, les noms trouvés dans la liste des prix, et de combien de pixels
  se trompaient les pastilles déplacées depuis la lecture d'avant. Le reste du texte de
  l'écran n'y est jamais écrit.

### Risque accepté

La lecture de l'écran n'est ni une lecture de la mémoire du jeu, ni une action sur le jeu :
l'outil regarde l'écran comme un logiciel de diffusion. C'est pourtant une zone grise des
règles de GGG, acceptée en connaissance de cause. Si GGG publie une règle contraire,
décochez **Prix à l'écran** : le filtre de marché et le prix au Ctrl+C restent.

## Réglages

Clic droit sur l'icône : ligue, minimum des modificateurs, filtre de marché, prix à l'écran,
enregistrement des copies, dossier des réglages. Le fichier est
`%APPDATA%\poe2-prix\settings.json` :

```json
{
  "version": 2,
  "league": "Conquerors of Wraeclast",
  "percent": 85,
  "contact": "",
  "saveSamples": false,
  "screenPrices": true,
  "minBadgeEx": 1,
  "baseFilter": "OnlineFilters/ER174xSj"
}
```

- `contact` : GGG demande qu'un outil qui interroge son API donne un moyen de contact dans
  l'en-tête `User-Agent`. Il est vide par défaut ; renseignez-y un pseudo ou une adresse si
  vous le souhaitez, puis relancez l'outil.
- `saveSamples` : enregistre chaque objet copié dans le dossier `samples\` du projet (exclu
  de git), utile pour ajouter des cas aux tests.
- `screenPrices` : prix à l'écran allumés ou non.
- `minBadgeEx` : seuil des pastilles en exalts (`1`, `5` ou `20`), ou `"div"` pour 1 div.
- `baseFilter` : votre filtre, recopié après nos blocs : un fichier du dossier des filtres,
  `OnlineFilters/<id>` pour un filtre suivi sur le site ; `""` : aucun ; `null` : pas encore
  choisi, l'outil prendra celui du jeu.

Les données de référence (libellés des modificateurs, bases) sont gardées un jour dans
`%APPDATA%\poe2-prix\cache`, les cours de poe.ninja trente minutes, les icônes des monnaies
pour de bon.

## Ce que l'outil ne fait pas

Pour rester dans les conditions de GGG :

- il ne lit jamais la mémoire du jeu et n'envoie aucune touche ni aucun clic au jeu ;
- il ne lit le presse-papiers qu'après un Ctrl+C du joueur, et n'y écrit jamais ;
- il ne capture l'écran que lorsque le jeu est au premier plan, et n'en garde aucune image,
  sauf les images de calibrage demandées ;
- il n'automatise aucun échange ;
- il respecte les limites de débit de l'API d'échange, lues dans les en-têtes de chaque
  réponse : il attend avant d'atteindre une limite, n'envoie jamais de rafale, et affiche le
  temps d'attente (« Limite de l'API, recherche dans 7 s ») ;
- il ne demande ni ne stocke le cookie de session `POESESSID`.

## Tests

```powershell
npm test
```

Les tests lisent de vrais textes d'objets copiés en jeu (`test/fixtures/items`, repris du
projet Exiled Exchange 2 sous licence MIT, voir `test/fixtures/README.md`) et les données de
l'API du 21 décembre 2026. Ils n'appellent jamais le réseau. Sous Windows, un test fait lire
au moteur de Windows des étiquettes dessinées (`test/fixtures/screens`) ; ces images se
redessinent avec :

```powershell
node_modules\electron\dist\electron.exe scripts\make-screen-fixtures.cjs
```

Pour essayer la fenêtre des prix sans le jeu :

```powershell
$env:POE2_PRIX_TEST_ITEM = "test\fixtures\items\rare-with-implicit.txt"; npm start
```

Pour essayer les prix à l'écran sans le jeu, dans une fenêtre PowerShell à part : l'outil lit
la scène d'essai comme si le jeu l'affichait, avec les cours du moment, enregistre la scène
et ses pastilles dans `pastilles.png`, puis se ferme. Aucune fenêtre ne s'affiche.
`POE2_PRIX_HOME` fait tourner une copie séparée, à côté de celle déjà ouverte, et
`POE2_PRIX_FILTER_DIR` écrit son filtre ailleurs que dans le dossier du jeu.

```powershell
$env:POE2_PRIX_HOME = "$env:TEMP\poe2-prix-essai"; $env:POE2_PRIX_FILTER_DIR = "$env:TEMP\poe2-prix-essai\filtres"; $env:POE2_PRIX_SCREEN_TEST = "test\fixtures\screens\scene.png"; $env:POE2_PRIX_CAPTURE = "$env:TEMP\pastilles.png"; npm start
```

## Organisation

| Dossier | Contenu |
|---|---|
| `src/core` | analyse du texte copié, correspondance des modificateurs, construction des recherches, limites de débit, clients de l'API et de poe.ninja, statistiques de prix ; marché, filtre, reconnaissance des noms, pastilles, suivi du décor d'une image à l'autre |
| `src/main` | processus Electron : presse-papiers, fenêtres, icône, réglages, écriture du filtre ; programme d'aide PowerShell (jeu au premier plan, lecture de texte), capture et couche des pastilles |
| `src/renderer` | la fenêtre des prix, la page de capture (cachée) et la couche des pastilles |
| `scripts` | dessin des images d'essai |
| `docs/superpowers` | conceptions et plans |
