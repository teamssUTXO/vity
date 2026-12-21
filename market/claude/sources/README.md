# Refaire le film

Ces sources font la deuxième version, `vity-plus-tard-v2`. Celles de la première, `vity-plus-tard.mp4`, sont dans le commit 26af348.

Depuis ce dossier (Bash, Node, FFmpeg et Chrome installés, `pnpm install` fait à la racine) :

1. `node capture.mjs` filme la vraie app dans `shots/` : Chrome invisible, données fictives, temps simulé à 1/60 s par image, donc aucune saccade. `node capture.mjs week ai` ne refait que ces scènes.
2. `bash musique.sh ../musique/Werq.mp3 musique.wav` monte la musique.
3. `bash render.sh musique.wav ../vity-plus-tard-v2` rend le film : `vity-plus-tard-v2.mp4` en 4K et `vity-plus-tard-v2-1080p.mp4`, 60 images par seconde.

`node render.mjs still <dossier> 12.5 13` rend des images seules, ici aux mesures 12,5 et 13.

- `film.js` : le film. Tous les temps y sont en mesures de la musique (1,92 s).
- `stage.js` : la caméra, les ombres et le flou de mouvement (WebGL).
- `capture.mjs`, `studio.mjs`, `studio.page.js` : les prises et le plateau.
- `story.mjs` : l'histoire et ses données fictives.
- `props.html` : les objets qui ne sont pas dans l'app (fenêtres pénibles, autres logiciels).
