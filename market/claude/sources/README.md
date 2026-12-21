# Refaire le film

Depuis ce dossier (Bash, Node, FFmpeg et Chrome installés, `pnpm install` fait à la racine) :

1. `npx playwright test -c capture.config.ts` filme la vraie app dans `shots/`, sur l'app de test (données fictives, dossier à part). Des fenêtres s'ouvrent à l'écran pendant 3 à 4 minutes : ne pas y toucher.
2. `bash musique.sh ../musique/Werq.mp3 musique.wav` monte la musique.
3. `bash render.sh musique.wav ../vity-plus-tard.mp4` rend le film.

`node render.mjs still 12.5 image.jpg` rend une seule image, à la mesure 12,5. Dans `film.html`, tous les temps sont en mesures de la musique (1,92 s).
