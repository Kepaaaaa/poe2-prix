# Textes d'objets pour les tests

## `items/*.txt` sauf `reconstructed-*`

Textes copiés en jeu (Ctrl+Alt+C, format avancé), repris des tests du projet
[Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2), fichier
`renderer/specs/Parser/items.ts`, sous licence MIT :

> MIT License
>
> Copyright (c) 2020 Alexander Drozdov
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software
> and associated documentation files (the "Software"), to deal in the Software without
> restriction, including without limitation the rights to use, copy, modify, merge, publish,
> distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
> Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
> BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

`rare-map-fake-all-props` n'a pas été repris : ses auteurs le disent fabriqué.

## `items/reconstructed-*.txt`

Reconstitués à la main d'après le format du jeu, faute de copie réelle :
`reconstructed-exalted-orb` (pile de monnaie) et `reconstructed-simple-ring` (le même anneau
que `rare-with-implicit`, au format simple de Ctrl+C). À remplacer par de vraies copies dès
qu'il y en a : le réglage « Enregistrer les copies » de l'outil les dépose dans `samples/`.

## `stats.json.gz`, `items.json.gz`

Données de référence de l'API d'échange de GGG
(`https://www.pathofexile.com/api/trade2/data/stats` et `/items`), téléchargées le
21 décembre 2026 et compressées.
