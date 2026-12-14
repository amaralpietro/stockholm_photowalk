const STOCKHOLM_CENTER = [59.3293, 18.0686];
const GRACE_RADIUS_METERS = 20;
const STEP_METERS = 20;
const STEP_PENALTY_POINTS = 20;
const MAX_ROUND_POINTS = 1000;

let currentIndex = 0;
let totalScore = 0;
let pendingLatLng = null;
let hasGuessed = false;

let guessMarker = null;
let targetMarker = null;
let graceCircle = null;
let connectorLine = null;

const roundLabelEl = document.getElementById("round-label");
const totalScoreEl = document.getElementById("total-score");
const photoImgEl = document.getElementById("photo-img");
const statusTextEl = document.getElementById("status-text");
const guessBtn = document.getElementById("guess-btn");
const nextBtn = document.getElementById("next-btn");
const roundResultEl = document.getElementById("round-result");

const map = L.map("map").setView(STOCKHOLM_CENTER, 12);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors"
}).addTo(map);

/**
 * Great-circle distance between two lat/lng points in meters (Haversine).
 */
function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * 1000 pts within 20m; loses 20 pts for each 20m step beyond 20m; min 0.
 */
function calculateScore(distanceMeters) {
  if (distanceMeters <= GRACE_RADIUS_METERS) {
    return MAX_ROUND_POINTS;
  }
  const extraMeters = distanceMeters - GRACE_RADIUS_METERS;
  const penaltySteps = Math.ceil(extraMeters / STEP_METERS);
  const score = MAX_ROUND_POINTS - penaltySteps * STEP_PENALTY_POINTS;
  return Math.max(0, score);
}

function clearRevealLayers() {
  [guessMarker, targetMarker, graceCircle, connectorLine].forEach((layer) => {
    if (layer) {
      map.removeLayer(layer);
    }
  });
  guessMarker = null;
  targetMarker = null;
  graceCircle = null;
  connectorLine = null;
}

function loadRound(index) {
  const photo = PHOTOWALK_PHOTOS[index];
  hasGuessed = false;
  pendingLatLng = null;

  clearRevealLayers();
  map.setView(STOCKHOLM_CENTER, 12);

  roundLabelEl.textContent = `${index + 1} / ${PHOTOWALK_PHOTOS.length}`;
  photoImgEl.src = photo.image;
  photoImgEl.alt = photo.title || "Stockholm photowalk photo";
  statusTextEl.textContent = "Click on the Stockholm map to place your guess pin.";

  guessBtn.disabled = true;
  guessBtn.hidden = false;
  nextBtn.hidden = true;
  roundResultEl.hidden = true;
  roundResultEl.innerHTML = "";
}

map.on("click", (e) => {
  if (hasGuessed) return;

  pendingLatLng = e.latlng;
  if (guessMarker) {
    guessMarker.setLatLng(pendingLatLng);
  } else {
    guessMarker = L.marker(pendingLatLng).addTo(map);
  }

  guessBtn.disabled = false;
  statusTextEl.textContent = "Pin placed. Click 'Lock In Guess' to check your spot.";
});

guessBtn.addEventListener("click", () => {
  if (!pendingLatLng || hasGuessed) return;
  hasGuessed = true;

  const photo = PHOTOWALK_PHOTOS[currentIndex];
  const distance = haversineMeters(
    pendingLatLng.lat,
    pendingLatLng.lng,
    photo.lat,
    photo.lng
  );
  const roundScore = calculateScore(distance);
  totalScore += roundScore;
  totalScoreEl.textContent = String(totalScore);

  const targetLatLng = L.latLng(photo.lat, photo.lng);
  targetMarker = L.circleMarker(targetLatLng, {
    radius: 8,
    color: "#10b981",
    fillColor: "#10b981",
    fillOpacity: 0.9
  }).addTo(map);

  graceCircle = L.circle(targetLatLng, {
    radius: GRACE_RADIUS_METERS,
    color: "#10b981",
    fillColor: "#10b981",
    fillOpacity: 0.2,
    weight: 2
  }).addTo(map);

  connectorLine = L.polyline([pendingLatLng, targetLatLng], {
    color: "#f59e0b",
    weight: 2,
    dashArray: "5, 6"
  }).addTo(map);

  map.fitBounds(connectorLine.getBounds().pad(0.25));

  roundResultEl.hidden = false;
  roundResultEl.innerHTML = `
    <strong>+${roundScore} pts</strong> — <strong>${Math.round(distance)} m</strong> away<br />
    <span><strong>${photo.title}</strong> (${photo.walkLabel})</span><br />
    <span>Photo by <strong>${photo.photographer}</strong></span><br />
    <span>${photo.clueNote}</span>
  `;

  guessBtn.hidden = true;
  const isLastRound = currentIndex >= PHOTOWALK_PHOTOS.length - 1;
  nextBtn.textContent = isLastRound ? "Play Again" : "Next Photo";
  nextBtn.hidden = false;
  statusTextEl.textContent = "Green circle shows the 20 m full-points radius.";
});

nextBtn.addEventListener("click", () => {
  if (currentIndex < PHOTOWALK_PHOTOS.length - 1) {
    currentIndex += 1;
    loadRound(currentIndex);
  } else {
    currentIndex = 0;
    totalScore = 0;
    totalScoreEl.textContent = "0";
    loadRound(0);
  }
});

loadRound(0);
