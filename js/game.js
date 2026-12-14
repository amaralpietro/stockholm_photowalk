const STOCKHOLM_CENTER = [59.3293, 18.0686];
const GRACE_RADIUS_METERS = 20;
const STEP_METERS = 20;
const STEP_PENALTY_POINTS = 20;
const MAX_ROUND_POINTS = 1000;

let currentIndex = 0;
let totalScore = 0;
let pendingLatLng = null;
let hasGuessed = false;
let isMapExpanded = false;

let guessMarker = null;
let targetMarker = null;
let graceCircle = null;
let connectorLine = null;

const workspaceEl = document.getElementById("workspace");
const roundLabelEl = document.getElementById("round-label");
const totalScoreEl = document.getElementById("total-score");
const photoFrameEl = document.getElementById("photo-frame");
const photoImgEl = document.getElementById("photo-img");
const frameCaptionEl = document.getElementById("frame-caption");
const zoomToggleBtn = document.getElementById("zoom-toggle");
const expandMapBtn = document.getElementById("expand-map-btn");

const photoFactsEl = document.getElementById("photo-facts");
const factWalkEl = document.getElementById("fact-walk");
const factPhotographerEl = document.getElementById("fact-photographer");
const factCoordsEl = document.getElementById("fact-coords");
const factNoteEl = document.getElementById("fact-note");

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

function setMapExpanded(expanded) {
  isMapExpanded = expanded;
  workspaceEl.classList.toggle("map-expanded", isMapExpanded);
  expandMapBtn.setAttribute("aria-expanded", String(isMapExpanded));
  expandMapBtn.textContent = isMapExpanded ? "Compact Map" : "Expand Map";
  setTimeout(() => {
    map.invalidateSize();
    if (hasGuessed && connectorLine) {
      map.fitBounds(connectorLine.getBounds().pad(0.25));
    }
  }, 240);
}

expandMapBtn.addEventListener("click", () => {
  setMapExpanded(!isMapExpanded);
});

zoomToggleBtn.addEventListener("click", () => {
  photoFrameEl.classList.toggle("is-cover");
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
  setMapExpanded(false);
  map.setView(STOCKHOLM_CENTER, 12);
  setTimeout(() => map.invalidateSize(), 60);

  const frameNumber = String(index + 1).padStart(2, "0");
  roundLabelEl.textContent = `${index + 1} / ${PHOTOWALK_PHOTOS.length}`;
  frameCaptionEl.textContent = `Frame ${frameNumber} · Click map to place pin · Press Enter to guess`;

  photoImgEl.src = photo.image;
  photoImgEl.alt = photo.title || "Stockholm photowalk photo";

  // Keep spoilers hidden until guess is made
  photoFactsEl.hidden = true;

  pinStateEl.textContent = "Click map to pin";
  pinStateEl.classList.remove("is-ready");
  statusTextEl.textContent =
    "Tip: Expand the map for street-level precision. Shortcuts: Enter to confirm, M to resize map.";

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
  statusTextEl.textContent = "Pin ready. Click Make Guess or press Enter.";
});

function submitGuess() {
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

  // Expand map slightly on reveal so the distance line and 20m circle are easy to inspect
  setMapExpanded(true);
  setTimeout(() => {
    map.fitBounds(connectorLine.getBounds().pad(0.28));
  }, 250);

  // Reveal Adam's .facts metadata ledger
  factWalkEl.textContent = photo.walkLabel;
  factPhotographerEl.textContent = photo.photographer;
  factCoordsEl.textContent = `${photo.lat.toFixed(6)}, ${photo.lng.toFixed(6)}`;
  factNoteEl.textContent = photo.clueNote;
  photoFactsEl.hidden = false;

  roundResultEl.hidden = false;
  roundResultEl.innerHTML = `
    <div class="score-row">
      <span class="score-pts">+${roundScore} PTS</span>
      <span class="score-dist">${Math.round(distance)} M AWAY</span>
    </div>
    <p class="reveal-title">${photo.title} — ${photo.walkLabel}</p>
  `;

  pinStateEl.textContent = `${Math.round(distance)} m from target`;
  guessBtn.hidden = true;
  const isLastRound = currentIndex >= PHOTOWALK_PHOTOS.length - 1;
  nextBtn.textContent = isLastRound ? "Play Again" : "Next Photo";
  nextBtn.hidden = false;
  statusTextEl.textContent = "Rust ring marks the 20 m full-points radius. Press Enter to continue.";
}

function advanceRound() {
  if (!hasGuessed) return;
  if (currentIndex < PHOTOWALK_PHOTOS.length - 1) {
    currentIndex += 1;
    loadRound(currentIndex);
  } else {
    currentIndex = 0;
    totalScore = 0;
    totalScoreEl.textContent = "0";
    loadRound(0);
  }
}

guessBtn.addEventListener("click", submitGuess);
nextBtn.addEventListener("click", advanceRound);

// TimeGuessr-style keyboard shortcuts: Enter to guess/next, M to toggle map size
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
  } else if (e.key.toLowerCase() === "m") {
    e.preventDefault();
    setMapExpanded(!isMapExpanded);
  }
});

loadRound(0);
