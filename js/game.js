const STOCKHOLM_CENTER = [59.3293, 18.0686];
let activePhotos = [...FALLBACK_PHOTOWALK_PHOTOS];
const GRACE_RADIUS_METERS = 20;
const STEP_METERS = 20;
const STEP_PENALTY_POINTS = 20;
const MAX_LOCATION_POINTS = 1000;

const MAX_TIME_POINTS = 1000;
const HOUR_PENALTY_POINTS = 100;
const DEFAULT_GUESS_HOUR = 12;

let currentIndex = 0;
let totalScore = 0;
let pendingLatLng = null;
let selectedHour = DEFAULT_GUESS_HOUR;
let hasGuessed = false;

let guessMarker = null;
let targetMarker = null;
let graceCircle = null;
let connectorLine = null;

const roundLabelEl = document.getElementById("round-label");
const totalScoreEl = document.getElementById("total-score");
const photoImgEl = document.getElementById("photo-img");
const frameCaptionEl = document.getElementById("frame-caption");

const hourDialEl = document.getElementById("hour-dial");
const hourDisplayEl = document.getElementById("hour-display");
const hourPrevBtn = document.getElementById("hour-prev");
const hourNextBtn = document.getElementById("hour-next");

const photoFactsEl = document.getElementById("photo-facts");
const factPhotographerEl = document.getElementById("fact-photographer");
const factWalkEl = document.getElementById("fact-walk");
const factTimeEl = document.getElementById("fact-time");
const factCoordsEl = document.getElementById("fact-coords");

const pinStateEl = document.getElementById("pin-state");
const statusTextEl = document.getElementById("status-text");
const guessBtn = document.getElementById("guess-btn");
const nextBtn = document.getElementById("next-btn");
const roundResultEl = document.getElementById("round-result");

const map = L.map("map").setView(STOCKHOLM_CENTER, 12);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors"
}).addTo(map);

function formatHour(hour) {
  const normalized = ((Number(hour) % 24) + 24) % 24;
  return `${String(normalized).padStart(2, "0")}:00`;
}

function setHour(newHour) {
  const clamped = Math.max(0, Math.min(23, Number(newHour)));
  selectedHour = clamped;
  hourDialEl.value = String(clamped);
  hourDisplayEl.textContent = formatHour(clamped);
}

hourDialEl.addEventListener("input", (e) => {
  if (hasGuessed) return;
  setHour(e.target.value);
});

hourPrevBtn.addEventListener("click", () => {
  if (hasGuessed) return;
  setHour(selectedHour - 1);
});

hourNextBtn.addEventListener("click", () => {
  if (hasGuessed) return;
  setHour(selectedHour + 1);
});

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
function calculateLocationScore(distanceMeters) {
  if (distanceMeters <= GRACE_RADIUS_METERS) {
    return MAX_LOCATION_POINTS;
  }
  const extraMeters = distanceMeters - GRACE_RADIUS_METERS;
  const penaltySteps = Math.ceil(extraMeters / STEP_METERS);
  const score = MAX_LOCATION_POINTS - penaltySteps * STEP_PENALTY_POINTS;
  return Math.max(0, score);
}

/**
 * Shortest circular hour difference on a 24h clock (0..12h).
 * 1000 pts for exact hour; loses 100 pts per hour off; min 0.
 */
function hourDiff(guessHour, targetHour) {
  const diff = Math.abs(guessHour - targetHour);
  return Math.min(diff, 24 - diff);
}

function calculateTimeScore(guessHour, targetHour) {
  const diff = hourDiff(guessHour, targetHour);
  return Math.max(0, MAX_TIME_POINTS - diff * HOUR_PENALTY_POINTS);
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
  const photo = activePhotos[index];
  hasGuessed = false;
  pendingLatLng = null;

  clearRevealLayers();
  setHour(DEFAULT_GUESS_HOUR);
  hourDialEl.disabled = false;
  hourPrevBtn.disabled = false;
  hourNextBtn.disabled = false;

  map.setView(STOCKHOLM_CENTER, 12);
  setTimeout(() => map.invalidateSize(), 60);

  const frameNumber = String(index + 1).padStart(2, "0");
  roundLabelEl.textContent = `${index + 1} / ${activePhotos.length}`;
  frameCaptionEl.textContent = `Frame ${frameNumber} · Pin spot & dial hour · Enter to guess`;

  photoImgEl.src = photo.image;
  photoImgEl.alt = `${photo.photographer} — ${photo.walkLabel}`;

  // Keep spoilers hidden until guess is made
  photoFactsEl.hidden = true;

  pinStateEl.textContent = "Click map to pin";
  pinStateEl.classList.remove("is-ready");
  statusTextEl.textContent =
    "Pick an hour on the dial and place a pin on the map. Shortcut: Enter to confirm.";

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

  pinStateEl.textContent = `Pinned · ${pendingLatLng.lat.toFixed(4)}, ${pendingLatLng.lng.toFixed(4)}`;
  pinStateEl.classList.add("is-ready");
  guessBtn.disabled = false;
  statusTextEl.textContent = `Pin ready · Dial set to ${formatHour(selectedHour)}. Click Make Guess or press Enter.`;
});

function submitGuess() {
  if (!pendingLatLng || hasGuessed) return;
  hasGuessed = true;

  hourDialEl.disabled = true;
  hourPrevBtn.disabled = true;
  hourNextBtn.disabled = true;

  const photo = activePhotos[currentIndex];
  const distance = haversineMeters(
    pendingLatLng.lat,
    pendingLatLng.lng,
    photo.lat,
    photo.lng
  );
  const locScore = calculateLocationScore(distance);
  const actualHour = typeof photo.hour === "number" ? photo.hour : 12;
  const diffHours = hourDiff(selectedHour, actualHour);
  const timeScore = calculateTimeScore(selectedHour, actualHour);
  const roundScore = locScore + timeScore;

  totalScore += roundScore;
  totalScoreEl.textContent = String(totalScore);

  const targetLatLng = L.latLng(photo.lat, photo.lng);
  targetMarker = L.circleMarker(targetLatLng, {
    radius: 8,
    color: "#0E0E0E",
    fillColor: "#6E3B1C",
    fillOpacity: 0.92
  }).addTo(map);

  graceCircle = L.circle(targetLatLng, {
    radius: GRACE_RADIUS_METERS,
    color: "#6E3B1C",
    fillColor: "#6E3B1C",
    fillOpacity: 0.2,
    weight: 2
  }).addTo(map);

  connectorLine = L.polyline([pendingLatLng, targetLatLng], {
    color: "#0E0E0E",
    weight: 2,
    dashArray: "5, 6"
  }).addTo(map);

  setTimeout(() => {
    map.fitBounds(connectorLine.getBounds().pad(0.28));
  }, 100);

  const actualFormatted = photo.timeLabel || formatHour(actualHour);

  // Reveal Adam's .facts metadata ledger: photographer highlighted first, walk volume after
  factPhotographerEl.textContent = photo.photographer;
  factWalkEl.textContent = photo.walkLabel;
  factTimeEl.textContent = `${actualFormatted} (you guessed ${formatHour(selectedHour)})`;
  factCoordsEl.textContent = `${photo.lat.toFixed(6)}, ${photo.lng.toFixed(6)}`;
  photoFactsEl.hidden = false;

  roundResultEl.hidden = false;
  roundResultEl.innerHTML = `
    <div class="score-row">
      <span class="score-pts">+${roundScore} PTS</span>
      <span class="score-dist">${Math.round(distance)} M · ${actualFormatted}</span>
    </div>
    <p class="score-breakdown">
      Place: +${locScore} pts · Time: +${timeScore} pts (${diffHours === 0 ? "exact hour" : `${diffHours}h off`})
    </p>
    <p class="reveal-photographer">Photo by ${photo.photographer}</p>
    <p class="reveal-volume">${photo.walkLabel}</p>
  `;

  pinStateEl.textContent = `${Math.round(distance)} m · ${actualFormatted}`;
  guessBtn.hidden = true;
  const isLastRound = currentIndex >= activePhotos.length - 1;
  nextBtn.textContent = isLastRound ? "Play Again" : "Next Photo";
  nextBtn.hidden = false;
  statusTextEl.textContent = `Actual time: ${actualFormatted}. Press Enter to continue.`;
}

function advanceRound() {
  if (!hasGuessed) return;
  if (currentIndex < activePhotos.length - 1) {
    currentIndex += 1;
    loadRound(currentIndex);
  } else {
    currentIndex = 0;
    totalScore = 0;
    totalScoreEl.textContent = "0";
    async function initGame() {
  activePhotos = await loadPhotowalkPhotos("data/photos.csv");
  currentIndex = 0;
  totalScore = 0;
  totalScoreEl.textContent = "0";
  loadRound(0);
}

initGame();
  }
}

guessBtn.addEventListener("click", submitGuess);
nextBtn.addEventListener("click", advanceRound);

// Keyboard shortcut: Enter to guess/next
document.addEventListener("keydown", (e) => {
  if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) {
    return;
  }
  if (e.key === "Enter") {
    if (!hasGuessed && pendingLatLng) {
      e.preventDefault();
      submitGuess();
    } else if (hasGuessed) {
      e.preventDefault();
      advanceRound();
    }
  }
});

async function initGame() {
  activePhotos = await loadPhotowalkPhotos("data/photos.csv");
  currentIndex = 0;
  totalScore = 0;
  totalScoreEl.textContent = "0";
  loadRound(0);
}

initGame();
