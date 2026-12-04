# Indicateurs statistiques par race de chiens


Mise en ligne de deux jeux de données permettant de quantifier l'évolution temporelle et spatiale de la popularité des races de chiens.
Une application web permettant de visualiser les résultats est disponible en ligne : https://mtmx.github.io/toutoustats/index.html



#### Jeux de données

- `stats_LOF.csv` compile le nombre d’inscriptions de chiens de race au LOF (Livre des Origines Françaises). Tous les 5 ans entre 1970 et 2005 puis pour chaque année entre 2005 et 2025.

Source : documents au format .pdf listant les statistiques pour chaque
année sur le site de la [Société Centrale
Canine](https://www.centrale-canine.fr/recherche/documents?searchQuery=&typeFilter=736).
Des erreurs dues aux nombreuses modifications/fusions taxonomiques depuis 1970 sont potentiellement inclues dans le fichier concaténé mis en ligne ici.


- `stats_LOF_raceSCC.csv` reprend les mêmes infos que le fichier précédent mais après correspondance des noms de races issu du référentiel de la Société Centrale Canine.

<br>


- `stats_ICAD_raceSCC.csv` compile par département et par race assimilée le nombre estimé de chiens vivants en 2022 d'après les immatriculations de l'I-CAD.

Source : jeu de données brut livré par I-Cad, les effectifs les plus faibles étant soumis au secret statistique.



