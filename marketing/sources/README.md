# Refaire le montage

Le film combine les captures de démonstration françaises du dépôt, des interactions redessinées pour être lisibles et des textes animés. La conversation avec l’IA illustre l’exemple de planification de la page MCP. Elle ne contient aucune donnée utilisateur.

## Son

*Une heure* est un instrumental original à 120 BPM. Le synthétiseur de `musique.py` reprend la quinte mi–si et le décalage de 320 ms de `src/lib/chime.ts`. Il exporte la musique seule dans `marketing/Une-heure.wav` et le mixage avec les clics dans `test-results/mix.wav`. Aucun échantillon musical externe n’est utilisé.

## Rendu local

Environnement utilisé sous Windows avec Python 3.14, FFmpeg avec libx264, Georgia Italic et les dépendances JavaScript du projet déjà installées. Lancer les commandes à la racine du dépôt. Les scripts remplacent les sorties correspondantes.

```powershell
python -m pip install --target test-results/video-deps numpy pillow skia-python==144.1 qrcode fonttools brotli
$env:PYTHONPATH = "test-results/video-deps"
python marketing/sources/musique.py
python marketing/sources/film.py
python marketing/sources/film.py cover
```

Pour prévisualiser quelques plans, passer les secondes à `film.py`, par exemple `python marketing/sources/film.py 2 10 31 44 71 91`. La planche est écrite dans `test-results/planche.jpg`.

Le QR code cible [la dernière version publiée](https://github.com/teamssUTXO/vity/releases/latest). Pour que les personnes regardant le film sur leur téléphone puissent aussi y accéder, ajouter ce lien cliquable à la description de la publication.
