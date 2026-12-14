# Stockholm Photowalk Guesser

A static browser game built with **Leaflet** and **OpenStreetMap**, inspired by TimeGuessr and set around Stockholm photowalks.

## Scoring Rules
- **Up to 1,000 points** per round.
- **20 m grace radius:** Any guess within 20 meters of the target scores the full **1,000 points**.
- **Penalty:** Every 20 meters beyond the initial 20 m radius deducts **20 points**, down to a minimum of **0 points**.

## Folder Structure
- `index.html` — Main page and game layout
- `css/style.css` — Styling and responsive layout
- `js/photos.js` — Photo entries, coordinates, photographer credit, and clue notes
- `js/game.js` — Map initialization, pin placement, distance calculation, and scoring
- `assets/photos/` — Place your photowalk photos here (add `e-hYPmClue2-s2qcu3aL3_a2.jpg` if not already included)

## Deploying to GitHub Pages
1. Extract the zip archive and push its contents to a GitHub repository.
2. Open your repository **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select your branch and `/ (root)`, and save.
