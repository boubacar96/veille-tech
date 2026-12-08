# Veille tech : conception

## Intention
L'utilisateur est technicien support IT et passionné de technologie. Il veut,
chaque jour sur son téléphone Android, un résumé qui lui signale d'abord les
alertes importantes pour son travail, puis l'actualité utile, avec des conseils
de bonnes pratiques.

## Objectifs
- Un résumé quotidien, en français.
- Alertes importantes mises en tête, avec « quoi faire ».
- Cinq rubriques : sécurité, système, IA, développement, maintenance.
- Un tip de bonnes pratiques par jour.
- Application mobile (PWA installable sur Android) avec notification quotidienne.

## Hors périmètre (première version)
Comptes utilisateurs, multi-utilisateurs, recherche, favoris, commentaires,
publication sur un store, alertes en temps réel dans la journée.

## Ce qui serait un échec
- Un mur de liens non triés, trop long à lire (cible : environ 5 minutes).
- Une information inventée par l'IA, ou sans lien vers sa source.
- Un jour sans résumé sans que l'utilisateur le sache.

## Contraintes
- Fonctionne PC éteint, sans serveur à administrer.
- Coût visé : zéro (proposition de l'auteur, à confirmer).
- Aucune information sur l'employeur ou son parc dans un dépôt ou une page publics.

## Approches envisagées
| Approche | Compromis | Décision |
|---|---|---|
| A. Tâche planifiée Claude | Sans code, mais ce n'est pas une application à soi | Écartée |
| B. Programme automatique + résumé IA | Un peu de mise en place | **Choisie par l'utilisateur** |
| C. Site complet (historique, recherche) | Long à construire et maintenir | Écartée pour l'instant |

Pour l'application : **PWA (choisie par l'utilisateur)** plutôt qu'une application
native, plus longue à construire et à mettre à jour.

## Fonctionnement (propositions de l'auteur)
1. **Collecte** : une tâche GitHub Actions s'exécute chaque matin et lit des flux
   RSS/API listés dans un fichier de configuration modifiable. Point de départ :
   CERT-FR (alertes et avis), catalogue CISA des failles exploitées, Microsoft
   (sécurité et état des versions Windows), BleepingComputer, IT-Connect, plus des
   sources IA et développement. Les adresses sont à vérifier à la construction.
2. **Tri** : ne garder que les nouveautés depuis le dernier passage réussi,
   supprimer les doublons.
3. **Alerte** : toute alerte CERT-FR, ou toute faille activement exploitée
   touchant un produit courant en entreprise (Windows, Microsoft 365, navigateurs,
   VPN, pare-feu). La liste de produits publique reste générique ; une liste propre
   au parc, si ajoutée, va dans un secret GitHub et ne doit apparaître ni dans la
   page publiée ni dans les journaux (appel de l'auteur).
   **Tip du jour** : tiré d'une liste de conseils vérifiés, chacun avec sa source
   (ANSSI, éditeurs), pour ne rien inventer (appel de l'auteur).
4. **Résumé** : une IA rédige en français à partir des seuls articles collectés ;
   chaque élément garde son lien source. Au plus 3 éléments par rubrique.
   Service proposé : offre gratuite de Google Gemini (conditions à vérifier),
   isolé dans un module pour pouvoir en changer.
5. **Publication** : le résumé est un fichier JSON, publié avec la PWA sur
   GitHub Pages. Les 7 derniers jours restent consultables.
6. **Notification** : Web Push. Un seul abonné, donc son abonnement est copié une
   fois depuis l'application vers un secret GitHub. Aucune base de données.

## Écran
```
Veille · date
ALERTES (ou « rien d'urgent »)
Sécurité / Système / IA / Dev / Maintenance : titre, résumé court, lien
Tip du jour
```
Le dernier résumé reste lisible hors connexion.

## Pannes
- Une source en panne : ignorée et signalée en bas du résumé.
- IA indisponible : publier les titres et liens non résumés, avec la mention.
- Échec complet : notification d'échec si possible, et l'application affiche la
  date du dernier résumé avec un avertissement s'il a plus d'un jour. Pas de
  service de surveillance externe en première version (appel de l'auteur).
- Fuseau horaire : réglage, Europe/Paris par défaut (appel de l'auteur).

## Sécurité
Clés (IA, Web Push) uniquement dans les secrets GitHub. Les textes collectés sont
des données non fiables : affichés sans HTML brut, et jamais traités par l'IA
comme des instructions.

## Laissé au constructeur
Langage, bibliothèques, mise en page, liste finale des sources, heure exacte
(par défaut vers 7 h, GitHub pouvant retarder l'exécution), tests.

## À confirmer par l'utilisateur
- Coût zéro et dépôt GitHub public (nécessaire pour Pages en offre gratuite).
