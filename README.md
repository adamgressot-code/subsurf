# Subsurf — prototype de plateforme ranked

Subsurf est un prototype fonctionnel de plateforme compétitive inspirée des duels de jeux de course. Il comprend :
- création de compte et connexion (mots de passe hachés avec `scrypt`) ;
- profils, statistiques et historique des matchs ;
- matchmaking simple avec recherche d'un adversaire proche en Elo ;
- classement public des joueurs connectés ;
- confirmation du résultat par les deux joueurs et mise à jour Elo ;
- interface responsive sombre.

## Lancer le site sur ton PC

1. Installe Node.js 18 ou plus récent : https://nodejs.org/
2. Décompresse `subsurf.zip`.
3. Ouvre un terminal dans le dossier `subsurf`.
4. Lance :
   ```bash
   npm start
   ```
5. Ouvre http://localhost:3000 dans ton navigateur.

Aucune dépendance npm externe n'est nécessaire.

## Important : ce qui reste à faire avant une vraie mise en ligne

Cette version est un MVP local. Les comptes et données sont enregistrés dans `data/db.json`. Les sessions sont en mémoire et seront réinitialisées au redémarrage du serveur. Pour une vraie exploitation en ligne, il faut notamment :
- utiliser une base de données persistante (PostgreSQL par exemple) et des sessions sécurisées persistantes ;
- activer HTTPS, ajouter une protection anti-abus / limitation des tentatives et une validation serveur renforcée ;
- mettre en place une vraie infrastructure de matchmaking multi-instance ;
- ajouter une procédure de modération et de résolution des litiges ;
- remplacer la confirmation manuelle des scores par une méthode de vérification fiable si le jeu le permet.

## À propos du jeu

Le site ne lance pas et ne contrôle pas Subway Surfers. Il organise les comptes, la file d'attente et les résultats déclarés par les deux joueurs. Il n'existe pas ici de connexion officielle à l'API du jeu ni de validation automatique des scores. Les deux joueurs doivent s'accorder sur le résultat ; en cas de désaccord, le match est marqué comme contesté et aucun Elo n'est attribué.

## Réinitialiser les données de test

Arrête le serveur puis supprime `data/db.json`. Le fichier sera recréé au prochain démarrage.
