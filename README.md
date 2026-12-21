# PoE2 Prix

Un outil personnel pour estimer le prix d'un objet de Path of Exile 2, sous Windows.

En jeu, survolez un objet et faites **Ctrl+C**. Une petite fenêtre s'ouvre près de la
souris, avec la médiane et la fourchette des prix d'objets comparables, et les cinq annonces
les moins chères. Les prix viennent de l'API d'échange officielle de GGG ; la monnaie et les
objets empilables sont estimés par les cours de poe.ninja, sans recherche sur le site
d'échange.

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

ou double-cliquez sur `lancer.bat`. L'outil se loge près de l'horloge (une pièce dorée) et
surveille le presse-papiers. Laissez le jeu en **plein écran fenêtré** : une fenêtre ne peut
pas s'afficher par-dessus le plein écran exclusif.

Le client du jeu doit être en **anglais** : l'outil lit les libellés anglais des objets.

## Utilisation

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

## Réglages

Clic droit sur l'icône : ligue, minimum des modificateurs, enregistrement des copies, dossier
des réglages. Le fichier est `%APPDATA%\poe2-prix\settings.json` :

```json
{
  "league": "Conquerors of Wraeclast",
  "percent": 85,
  "contact": "",
  "saveSamples": false
}
```

- `contact` : GGG demande qu'un outil qui interroge son API donne un moyen de contact dans
  l'en-tête `User-Agent`. Il est vide par défaut ; renseignez-y un pseudo ou une adresse si
  vous le souhaitez, puis relancez l'outil.
- `saveSamples` : enregistre chaque objet copié dans le dossier `samples\` du projet (exclu
  de git), utile pour ajouter des cas aux tests.

Les données de référence (libellés des modificateurs, bases) sont gardées un jour dans
`%APPDATA%\poe2-prix\cache`, les cours de poe.ninja trente minutes.

## Ce que l'outil ne fait pas

Pour rester dans les conditions de GGG :

- il ne lit jamais la mémoire du jeu et n'envoie aucune touche au jeu ;
- il ne lit le presse-papiers qu'après un Ctrl+C du joueur, et n'y écrit jamais ;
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
l'API du 21 décembre 2026. Ils n'appellent jamais le réseau.

Pour essayer l'application sans le jeu :

```powershell
$env:POE2_PRIX_TEST_ITEM = "test\fixtures\items\rare-with-implicit.txt"; npm start
```

## Organisation

| Dossier | Contenu |
|---|---|
| `src/core` | analyse du texte copié, correspondance des modificateurs, construction des recherches, limites de débit, clients de l'API et de poe.ninja, statistiques de prix |
| `src/main` | processus Electron : presse-papiers, fenêtre, icône, réglages |
| `src/renderer` | la fenêtre en surimpression |
| `docs/superpowers` | conception et plan |
