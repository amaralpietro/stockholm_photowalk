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

photoImgEl.addEventListener("error", () => {
  const fallbackSrc = FALLBACK_PHOTOWALK_PHOTOS[0]?.image;
  if (fallbackSrc && photoImgEl.getAttribute("src") !== fallbackSrc) {
    photoImgEl.src = fallbackSrc;
  } else {
    statusTextEl.textContent =
      `Image file not found at ${photoImgEl.getAttribute("src")}. Check assets/photos/.`;
  }
});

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

function calculateLocationScore(distanceMeters) {
  if (distanceMeters <= GRACE_RADIUS_METERS) {
    return MAX_LOCATION_POINTS;
  }
  const extraMeters = distanceMeters - GRACE_RADIUS_METERS;
  const penaltySteps = Math.ceil(extraMeters / STEP_METERS);
  const score = MAX_LOCATION_POINTS - penaltySteps * STEP_PENALTY_POINTS;
  return Math.max(0, score);
}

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
  if (!Array.isArray(activePhotos) || activePhotos.length === 0) {
    activePhotos = [...FALLBACK_PHOTOWALK_PHOTOS];
  }
  const safeIndex = ((index % activePhotos.length) + activePhotos.length) % activePhotos.length;
  currentIndex = safeIndex;

  const photo = activePhotos[currentIndex];
  hasGuessed = false;
  pendingLatLng = null;

  clearRevealLayers();
  resetPhotoViewport();
  setHour(DEFAULT_GUESS_HOUR);
  hourDialEl.disabled = false;
  hourPrevBtn.disabled = false;
  hourNextBtn.disabled = false;

  map.setView(STOCKHOLM_CENTER, 12);
  setTimeout(() => map.invalidateSize(), 60);

  const frameNumber = String(currentIndex + 1).padStart(2, "0");
  roundLabelEl.textContent = `${currentIndex + 1} / ${activePhotos.length}`;
  frameCaptionEl.textContent = `Frame ${frameNumber} · Pin spot & dial hour · Enter to guess`;

  photoImgEl.src = normalizeImagePath(photo.image);
  photoImgEl.alt = `${photo.photographer} — ${photo.walkLabel}`;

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
  nextBtn.textContent = "Next Photo";
  nextBtn.hidden = false;
  statusTextEl.textContent = `Actual time: ${actualFormatted}. Click Next Photo or press Enter for the next photo.`;
}

function advanceRound() {
  if (!hasGuessed) return;
  if (currentIndex < activePhotos.length - 1) {
    loadRound(currentIndex + 1);
  } else {
    loadRound(0);
  }
}

guessBtn.addEventListener("click", submitGuess);
nextBtn.addEventListener("click", advanceRound);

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


// --- Interactive Photo Zoom & Pan (Zoom + Move Around Simultaneously) ---
const photoStageEl = document.getElementById("photo-stage");
const photoCanvasEl = document.getElementById("photo-canvas");
const zoomInBtn = document.getElementById("photo-zoom-in");
const zoomOutBtn = document.getElementById("photo-zoom-out");
const zoomResetBtn = document.getElementById("photo-zoom-reset");
const zoomReadoutEl = document.getElementById("photo-zoom-readout");

const MIN_PHOTO_ZOOM = 1;
const MAX_PHOTO_ZOOM = 6;
const ZOOM_STEP = 1.25;

let photoScale = 1;
let photoTranslateX = 0;
let photoTranslateY = 0;

let isPointerDown = false;
let didDragMove = false;
let dragStartX = 0;
let dragStartY = 0;
let dragOriginX = 0;
let dragOriginY = 0;

let activeTouchPointers = new Map();
let pinchStartDistance = null;
let pinchStartScale = 1;
let pinchStartMidClient = null;
let pinchStartTranslate = { x: 0, y: 0 };

function clampPhotoPan(tx, ty, scale) {
  if (!photoStageEl) return { x: tx, y: ty };
  const stageRect = photoStageEl.getBoundingClientRect();
  if (!stageRect.width || !stageRect.height) return { x: tx, y: ty };

  // Allow generous movement around when zoomed in, while keeping image anchored inside stage
  const scaledW = stageRect.width * scale;
  const scaledH = stageRect.height * scale;

  const maxPanX = Math.max(stageRect.width * 0.45, Math.abs(scaledW - stageRect.width) * 0.65);
  const maxPanY = Math.max(stageRect.height * 0.45, Math.abs(scaledH - stageRect.height) * 0.65);

  const clampedX = Math.max(-maxPanX, Math.min(maxPanX, tx));
  const clampedY = Math.max(-maxPanY, Math.min(maxPanY, ty));
  return { x: clampedX, y: clampedY };
}

function applyPhotoTransform() {
  if (!photoCanvasEl) return;
  const clamped = clampPhotoPan(photoTranslateX, photoTranslateY, photoScale);
  photoTranslateX = clamped.x;
  photoTranslateY = clamped.y;

  photoCanvasEl.style.transform = `translate3d(${photoTranslateX}px, ${photoTranslateY}px, 0) scale(${photoScale})`;
  if (zoomReadoutEl) {
    zoomReadoutEl.textContent = `${Math.round(photoScale * 100)}%`;
  }
}

function resetPhotoViewport() {
  photoScale = 1;
  photoTranslateX = 0;
  photoTranslateY = 0;
  isPointerDown = false;
  didDragMove = false;
  pinchStartDistance = null;
  if (photoStageEl) {
    photoStageEl.classList.remove("is-panning");
  }
  applyPhotoTransform();
}

function zoomPhotoAtClientPoint(targetScale, clientX, clientY) {
  if (!photoStageEl) return;
  const clampedScale = Math.max(MIN_PHOTO_ZOOM, Math.min(MAX_PHOTO_ZOOM, targetScale));
  if (Math.abs(clampedScale - photoScale) < 0.0001) return;

  const rect = photoStageEl.getBoundingClientRect();
  const focusX = clientX != null ? clientX - rect.left : rect.width / 2;
  const focusY = clientY != null ? clientY - rect.top : rect.height / 2;

  const scaleRatio = clampedScale / photoScale;
  photoTranslateX = focusX - (focusX - photoTranslateX) * scaleRatio;
  photoTranslateY = focusY - (focusY - photoTranslateY) * scaleRatio;
  photoScale = clampedScale;

  if (Math.abs(photoScale - 1) < 0.01 && clientX == null) {
    photoTranslateX = 0;
    photoTranslateY = 0;
  }

  applyPhotoTransform();
}

function getTouchDistance(p1, p2) {
  return Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
}

function getTouchMidpoint(p1, p2) {
  return {
    clientX: (p1.clientX + p2.clientX) / 2,
    clientY: (p1.clientY + p2.clientY) / 2
  };
}

if (photoStageEl) {
  // Wheel zoom centered on cursor while letting user pan freely at any time
  photoStageEl.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
      zoomPhotoAtClientPoint(photoScale * factor, e.clientX, e.clientY);
    },
    { passive: false }
  );

  // Pointer drag pan (works at 100% and any zoom level, including while zooming)
  photoStageEl.addEventListener("pointerdown", (e) => {
    if (e.target && e.target.closest(".photo-zoom-hud")) return;
    activeTouchPointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

    if (activeTouchPointers.size === 2) {
      const pts = Array.from(activeTouchPointers.values());
      pinchStartDistance = Math.max(1, getTouchDistance(pts[0], pts[1]));
      pinchStartScale = photoScale;
      pinchStartMidClient = getTouchMidpoint(pts[0], pts[1]);
      pinchStartTranslate = { x: photoTranslateX, y: photoTranslateY };
      isPointerDown = false;
      return;
    }

    isPointerDown = true;
    didDragMove = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragOriginX = photoTranslateX;
    dragOriginY = photoTranslateY;
    photoStageEl.classList.add("is-panning");
    if (photoStageEl.setPointerCapture) {
      try {
        photoStageEl.setPointerCapture(e.pointerId);
      } catch (_) {}
    }
  });

  photoStageEl.addEventListener("pointermove", (e) => {
    if (activeTouchPointers.has(e.pointerId)) {
      activeTouchPointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    }

    // Two-finger pinch zoom + simultaneous two-finger pan
    if (activeTouchPointers.size === 2 && pinchStartDistance && pinchStartMidClient) {
      const pts = Array.from(activeTouchPointers.values());
      const currentDist = Math.max(1, getTouchDistance(pts[0], pts[1]));
      const currentMid = getTouchMidpoint(pts[0], pts[1]);
      const nextScale = Math.max(
        MIN_PHOTO_ZOOM,
        Math.min(MAX_PHOTO_ZOOM, pinchStartScale * (currentDist / pinchStartDistance))
      );

      const rect = photoStageEl.getBoundingClientRect();
      const midX = currentMid.clientX - rect.left;
      const midY = currentMid.clientY - rect.top;
      const scaleRatio = nextScale / pinchStartScale;

      const panDeltaX = currentMid.clientX - pinchStartMidClient.clientX;
      const panDeltaY = currentMid.clientY - pinchStartMidClient.clientY;

      photoScale = nextScale;
      photoTranslateX =
        midX - (midX - pinchStartTranslate.x) * scaleRatio + panDeltaX;
      photoTranslateY =
        midY - (midY - pinchStartTranslate.y) * scaleRatio + panDeltaY;
      didDragMove = true;
      applyPhotoTransform();
      return;
    }

    if (!isPointerDown) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (Math.hypot(dx, dy) > 3) {
      didDragMove = true;
    }
    photoTranslateX = dragOriginX + dx;
    photoTranslateY = dragOriginY + dy;
    applyPhotoTransform();
  });

  function handlePointerEnd(e) {
    activeTouchPointers.delete(e.pointerId);
    if (activeTouchPointers.size < 2) {
      pinchStartDistance = null;
      pinchStartMidClient = null;
    }
    if (e.pointerId !== undefined && photoStageEl.releasePointerCapture) {
      try {
        photoStageEl.releasePointerCapture(e.pointerId);
      } catch (_) {}
    }
    if (activeTouchPointers.size === 0) {
      isPointerDown = false;
      photoStageEl.classList.remove("is-panning");
      setTimeout(() => {
        didDragMove = false;
      }, 0);
    }
  }

  photoStageEl.addEventListener("pointerup", handlePointerEnd);
  photoStageEl.addEventListener("pointercancel", handlePointerEnd);

  // Double-click toggles quick zoom in / reset
  photoStageEl.addEventListener("dblclick", (e) => {
    if (e.target && e.target.closest(".photo-zoom-hud")) return;
    if (photoScale > 1.05) {
      resetPhotoViewport();
    } else {
      zoomPhotoAtClientPoint(2.25, e.clientX, e.clientY);
    }
  });
}

if (zoomInBtn) {
  zoomInBtn.addEventListener("click", () => {
    zoomPhotoAtClientPoint(photoScale * ZOOM_STEP);
  });
}

if (zoomOutBtn) {
  zoomOutBtn.addEventListener("click", () => {
    zoomPhotoAtClientPoint(photoScale / ZOOM_STEP);
  });
}

if (zoomResetBtn) {
  zoomResetBtn.addEventListener("click", () => {
    resetPhotoViewport();
  });
}

// Keyboard shortcuts for inspecting the photo (+ / - / 0)
document.addEventListener("keydown", (e) => {
  if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) {
    return;
  }
  if (e.key === "+" || e.key === "=") {
    e.preventDefault();
    zoomPhotoAtClientPoint(photoScale * ZOOM_STEP);
  } else if (e.key === "-" || e.key === "_") {
    e.preventDefault();
    zoomPhotoAtClientPoint(photoScale / ZOOM_STEP);
  } else if (e.key === "0") {
    e.preventDefault();
    resetPhotoViewport();
  }
});

resetPhotoViewport();
