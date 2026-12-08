# Veille tech v2 : application complète

Complète `2026-12-08-veille-tech-design.md` (v1, construite, non publiée). Ce qui
n'est pas redit ici reste valable : PWA Android, GitHub Actions + Pages, dépôt public,
coût zéro, Gemini, rien d'inventé, aucun HTML brut, rien sur l'employeur.

## Intention
L'utilisateur, technicien support IT et passionné de tech, veut une application
complète, pas seulement un résumé du matin. Il veut choisir ses rubriques et ses
sources RSS depuis le téléphone, être prévenu dans la journée quand une alerte
importante tombe, et garder, retrouver et partager les articles.

## Demandé par l'utilisateur
1. **Rubriques personnalisables** (ex. IA, mobile, sécurité, maintenance) : créer,
   renommer, supprimer, ordonner, avec un emoji.
2. **Ajouter ses propres flux RSS** depuis l'application.
3. **Vérification toutes les 2 h**, notification seulement en cas de nouvelle alerte ;
   résumé complet le matin.
4. **À lire plus tard / favoris.**
5. **Marquer comme lu**, compteur de nouveautés.
6. **Recherche** dans un historique de 30 jours.
7. **Réglages** : rubriques suivies, plage horaire des notifications, mode
   « alertes seulement » ou « tout ».
8. **Partager** un article (Teams, WhatsApp, mail).
9. **Fiche pratique** par alerte.

## Hors périmètre
Plusieurs utilisateurs ou appareils synchronisés, comptes, store, serveur à
administrer, notifications à la minute.

## Ce qui serait un échec
- Des notifications si fréquentes ou vides qu'on finit par les couper.
- Une rubrique ou une source ajoutée qui « disparaît » sans explication.
- Une fiche d'alerte avec des produits, une gravité ou un lien inventés.
- Perdre favoris et articles lus à la moindre mise à jour de l'application.

## Approches retenues
| Sujet | Choix | Alternatives écartées |
|---|---|---|
| Modifier sources et rubriques depuis le téléphone | L'application écrit `config/settings.json` dans le dépôt via l'API GitHub, avec un **jeton GitHub à portée fine** (ce seul dépôt, contenu en écriture) saisi une fois et gardé sur le téléphone. **Choisi par l'utilisateur.** | Éditer sur GitHub (pas « dans l'appli ») ; un vrai serveur (coût, maintenance) |
| Toutes les 2 h | Une exécution toutes les 2 h, de 7 h à 21 h ; celle de 7 h envoie toujours le résumé, les autres seulement s'il y a une nouvelle alerte. **Choisi par l'utilisateur.** | Notifier à chaque passage (bruit) |
| Favoris, lus, réglages d'affichage | Gardés **sur le téléphone** (IndexedDB), pas dans le dépôt public. Appel de l'auteur. | Les stocker dans le dépôt (publics, et un commit à chaque clic) |

## Fonctionnement (appels de l'auteur sauf mention)
- **Réglages partagés** `config/settings.json` (public, lu par le programme) :
  rubriques `[{id, nom, emoji}]` ordonnées, sources `[{nom, url, rubrique, type}]`,
  mode de notification, plage horaire (par défaut 7 h–21 h). Les sources et tips
  actuels deviennent les valeurs par défaut. Rubriques par défaut : Sécurité, Système,
  IA, Développement, Maintenance, Mobile.
- **Classement** : chaque source a une rubrique par défaut ; l'IA peut placer un
  article dans une autre rubrique de la liste de l'utilisateur, jamais dans une
  rubrique inventée. Supprimer une rubrique demande où renvoyer ses sources.
- **Ajout d'un flux** : l'application essaie de lire le flux ; si le navigateur l'en
  empêche, elle l'enregistre quand même avec la mention « sera vérifié au prochain
  passage ». Une source en panne reste signalée dans le résumé et dans l'écran
  « Mes sources ». Avertir que la liste est publique (pas d'adresse interne).
- **Passages dans la journée** : chaque passage ajoute ses nouveautés au résumé du
  jour (fusion déjà en place) ; au plus 3 éléments par rubrique *et par passage*
  dans le résumé, tous les articles restant dans l'historique.
- **Historique 30 jours** : un fichier d'archive par jour avec tous les articles
  retenus (titre, lien, source, rubrique, résumé court), pour la recherche faite sur
  le téléphone.
- **Fiche d'alerte** : gravité par règle (CISA = « exploitée activement »,
  CERT-FR = « alerte CERT-FR »), identifiants CVE repérés dans le texte source
  (liens NVD), produits touchés et « quoi faire » proposés par l'IA à partir du seul
  texte, lien vers l'avis d'origine.
- **Modes de notification** : « alertes seulement » (par défaut) = résumé au
  premier passage de la plage horaire, puis une notification par passage seulement
  s'il y a une nouvelle alerte. « Tout » = pareil, plus une notification groupée
  (« 6 nouveaux articles ») à chaque passage qui apporte des nouveautés.
- **Rubriques suivies** : réglage partagé. Une rubrique non suivie n'est ni
  collectée ni résumée (économise le quota), mais les alertes CERT-FR et CISA
  passent toujours.
- **Plage horaire** : les passages restent fixes (toutes les 2 h, 7 h–21 h, le
  jeton ne peut pas modifier l'automatisation). La plage choisie, comprise dans
  7 h–21 h, filtre seulement les notifications : le résumé part au premier passage
  dans la plage, une alerte trouvée hors plage est notifiée au premier passage
  suivant dans la plage.
- **Lu / nouveau** : un article est « lu » quand on l'ouvre ou qu'on marque tout lu ;
  le compteur porte sur les articles non lus des 7 derniers jours.
- **Partage** : partage natif Android (titre + lien), copie du lien en secours.
- **Écrans** : Aujourd'hui · Rechercher · À lire · Réglages (rubriques, sources,
  notifications, jeton GitHub).

## Pannes et sécurité
- Jeton GitHub absent ou refusé : les réglages partagés restent en lecture seule,
  avec un message qui dit quoi faire. Le jeton n'est jamais affiché ni envoyé
  ailleurs qu'à l'API GitHub.
- Deux modifications concurrentes de `settings.json` : l'API GitHub refuse la
  seconde ; l'application relit et redemande.
- `settings.json` invalide : le programme garde les réglages par défaut et le
  signale dans le résumé.
- Quota Gemini : 8 passages par jour, sous la limite gratuite ; en cas de refus,
  repli sur les titres comme en v1.

## Laissé au constructeur
Mise en page des écrans, structure des fichiers, format exact des archives, nombre
d'emojis proposés, tests.
