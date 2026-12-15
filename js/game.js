const STOCKHOLM_CENTER = [59.3293, 18.0686];
let activePhotos = [...FALLBACK_PHOTOWALK_PHOTOS];
let roundQueue = [];

function normalizePhotographerKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function shuffleInPlace(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Builds a single-session round sequence where:
 * 1) Each photo appears at most once in the session.
 * 2) No two consecutive photos share the same photographer (when a valid ordering exists).
 */
function buildSessionRoundQueue(photos) {
  if (!Array.isArray(photos) || photos.length === 0) return [];
  if (photos.length === 1) return [photos[0]];

  const pool = shuffleInPlace([...photos]);

  function backtrack(chosen, remaining) {
    if (remaining.length === 0) return chosen;

    const prevKey =
      chosen.length > 0 ? normalizePhotographerKey(chosen[chosen.length - 1].photographer) : null;

    const validIndices = [];
    for (let i = 0; i < remaining.length; i += 1) {
      const candidateKey = normalizePhotographerKey(remaining[i].photographer);
      if (prevKey === null || candidateKey !== prevKey) {
        validIndices.push(i);
      }
    }

    shuffleInPlace(validIndices);

    for (const idx of validIndices) {
      const nextItem = remaining[idx];
      const nextRemaining = remaining.slice(0, idx).concat(remaining.slice(idx + 1));
      const result = backtrack(chosen.concat(nextItem), nextRemaining);
      if (result) return result;
    }

    return null;
  }

  const strictSequence = backtrack([], pool);
  return strictSequence || pool;
}

function getSessionPhotos() {
  if (!Array.isArray(roundQueue) || roundQueue.length === 0) {
    roundQueue = buildSessionRoundQueue(activePhotos);
  }
  return roundQueue;
}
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
let isGameOver = false;
let roundHistory = [];

let guessMarker = null;
let resultGuessMarker = null;
let resultTargetMarker = null;
let resultGraceCircle = null;
let resultConnectorLine = null;

const guessScreenEl = document.getElementById("guess-screen");
const resultScreenEl = document.getElementById("result-screen");
const finalScreenEl = document.getElementById("final-screen");

const roundLabelEl = document.getElementById("round-label");
const totalScoreEl = document.getElementById("total-score");
const photoImgEl = document.getElementById("photo-img");
const photoPhotographerEl = document.getElementById("photo-photographer-name");

const hourDrumListEl = document.getElementById("hour-drum-list");
const hourUpBtn = document.getElementById("hour-up-btn");
const hourDownBtn = document.getElementById("hour-down-btn");
const DRUM_ITEM_HEIGHT = 40;
const DRUM_DRAG_SENSITIVITY = 0.55;
const DRUM_WHEEL_THRESHOLD = 48;
let drumItems = [];
let isDrumScrollingProgrammatically = false;
let drumScrollTimeout = null;
let isDrumDragging = false;
let drumDragStartY = 0;
let drumDragStartScrollTop = 0;
let drumWheelAccum = 0;

function buildHourDrum() {
  if (!hourDrumListEl) return;
  hourDrumListEl.innerHTML = "";
  drumItems = [];

  for (let h = 0; h < 24; h += 1) {
    const item = document.createElement("div");
    item.id = `hour-opt-${h}`;
    item.className = "alarm-drum-item";
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", h === selectedHour ? "true" : "false");
    item.dataset.hour = String(h);
    item.textContent = String(h).padStart(2, "0");

    item.addEventListener("click", () => {
      if (hasGuessed) return;
      setHour(h, true);
    });

    hourDrumListEl.appendChild(item);
    drumItems.push(item);
  }
}

function updateDrumVisualStates(activeHour) {
  drumItems.forEach((item, idx) => {
    const diff = Math.abs(idx - activeHour);
    item.classList.toggle("is-selected", diff === 0);
    item.classList.toggle("is-near", diff === 1);
    item.setAttribute("aria-selected", diff === 0 ? "true" : "false");
  });
  if (hourDrumListEl) {
    hourDrumListEl.setAttribute("aria-activedescendant", `hour-opt-${activeHour}`);
  }
}

function setDrumDisabled(disabled) {
  if (!hourDrumListEl) return;
  hourDrumListEl.classList.toggle("is-disabled", Boolean(disabled));
  hourDrumListEl.setAttribute("aria-disabled", String(Boolean(disabled)));
  hourDrumListEl.tabIndex = disabled ? -1 : 0;
  if (hourUpBtn) hourUpBtn.disabled = Boolean(disabled);
  if (hourDownBtn) hourDownBtn.disabled = Boolean(disabled);
}

const resultCreditEl = document.getElementById("result-credit");
const resultInstagramEl = document.getElementById("result-instagram");
const resultWalkTitleEl = document.getElementById("result-walk-title");

function parseInstagramLink(rawValue) {
  const cleaned = String(rawValue || "").trim().replace(/^["']|["']$/g, "");
  if (!cleaned) return null;

  let rawHandle = "";

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleaned) && !/^https?:\/\//i.test(cleaned)) {
    return null;
  }

  if (/^https?:\/\//i.test(cleaned) || /^(?:www\.)?instagram\.com/i.test(cleaned)) {
    const fullUrl = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    try {
      const parsed = new URL(fullUrl);
      const host = parsed.hostname.toLowerCase();
      if (host !== "instagram.com" && host !== "www.instagram.com") {
        return null;
      }
      const parts = parsed.pathname.split("/").filter(Boolean);
      rawHandle = (parts[0] || "").replace(/^@+/, "");
    } catch (_) {
      return null;
    }
  } else {
    rawHandle = cleaned
      .replace(/^@+/, "")
      .replace(/^\/+|\/+$/g, "")
      .split("/")[0]
      .trim();
  }

  // Instagram usernames allow letters, numbers, periods, and underscores (1..30 chars)
  if (!/^[A-Za-z0-9._]{1,30}$/.test(rawHandle)) {
    return null;
  }

  return {
    handle: `@${rawHandle}`,
    url: `https://www.instagram.com/${rawHandle}/`
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
const resultActualTimeEl = document.getElementById("result-actual-time");
const resultTimeDiffEl = document.getElementById("result-time-diff");
const resultDistanceCaptionEl = document.getElementById("result-distance-caption");
const resultPhotoImgEl = document.getElementById("result-photo-img");
const resultTimePtsEl = document.getElementById("result-time-pts");
const resultLocPtsEl = document.getElementById("result-loc-pts");
const resultTotalPtsEl = document.getElementById("result-total-pts");

const finalTotalPtsEl = document.getElementById("final-total-pts");
const finalMaxPtsEl = document.getElementById("final-max-pts");
const finalTimePtsEl = document.getElementById("final-time-pts");
const finalLocPtsEl = document.getElementById("final-loc-pts");
const finalAvgDistEl = document.getElementById("final-avg-dist");
const finalAvgHourEl = document.getElementById("final-avg-hour");
const finalRoundsBodyEl = document.getElementById("final-rounds-body");
const playAgainBtn = document.getElementById("play-again-btn");

const pinStateEl = document.getElementById("pin-state");
const statusTextEl = document.getElementById("status-text");
const guessBtn = document.getElementById("guess-btn");
const nextBtn = document.getElementById("next-btn");

const map = L.map("map").setView(STOCKHOLM_CENTER, 12);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors"
}).addTo(map);

const mobileMinimapEl = document.getElementById("mobile-minimap");
const mobileMinimapBtn = document.getElementById("mobile-minimap-btn");
const mobileMinimapBadge = document.getElementById("mobile-minimap-badge");
const mobileMapPhotoPip = document.getElementById("mobile-map-photo-pip");
const mobileMapPhotoImg = document.getElementById("mobile-map-photo-img");

const mobileMinimap = mobileMinimapEl
  ? L.map("mobile-minimap", {
      center: STOCKHOLM_CENTER,
      zoom: 11,
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      tap: false
    })
  : null;

if (mobileMinimap) {
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19
  }).addTo(mobileMinimap);
}

let mobileMiniGuessMarker = null;

function syncMobileMiniMap() {
  if (!mobileMinimap) return;
  mobileMinimap.invalidateSize();
  if (pendingLatLng) {
    mobileMinimap.setView(pendingLatLng, Math.max(mobileMinimap.getZoom(), 13));
    if (mobileMiniGuessMarker) {
      mobileMiniGuessMarker.setLatLng(pendingLatLng);
    } else {
      mobileMiniGuessMarker = L.circleMarker(pendingLatLng, {
        radius: 6,
        color: "#FFFFFF",
        fillColor: "#EE6B56",
        fillOpacity: 1,
        weight: 2
      }).addTo(mobileMinimap);
    }
    if (mobileMinimapBtn) mobileMinimapBtn.classList.add("has-pin");
    if (mobileMinimapBadge) mobileMinimapBadge.textContent = "Pinned · Tap";
  } else {
    if (mobileMiniGuessMarker) {
      mobileMinimap.removeLayer(mobileMiniGuessMarker);
      mobileMiniGuessMarker = null;
    }
    mobileMinimap.setView(STOCKHOLM_CENTER, 11);
    if (mobileMinimapBtn) mobileMinimapBtn.classList.remove("has-pin");
    if (mobileMinimapBadge) mobileMinimapBadge.textContent = "Tap map to pin";
  }
}

const resultMap = L.map("result-map").setView(STOCKHOLM_CENTER, 12);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors"
}).addTo(resultMap);

photoImgEl.addEventListener("error", () => {
  const fallbackSrc = FALLBACK_PHOTOWALK_PHOTOS[0]?.image;
  if (fallbackSrc && photoImgEl.getAttribute("src") !== fallbackSrc) {
    photoImgEl.src = fallbackSrc;
  } else {
    statusTextEl.textContent =
      `Image file not found at ${photoImgEl.getAttribute("src")}. Check assets/photos/.`;
  }
});

const resultPhotoCardEl = resultPhotoImgEl
  ? resultPhotoImgEl.closest(".result-photo-card")
  : null;

function syncResultPhotoOrientation() {
  if (!resultPhotoCardEl || !resultPhotoImgEl) return;
  const w = resultPhotoImgEl.naturalWidth;
  const h = resultPhotoImgEl.naturalHeight;
  const isVertical = Boolean(w && h && h > w);
  resultPhotoCardEl.classList.toggle("is-vertical", isVertical);
}

resultPhotoImgEl.addEventListener("load", syncResultPhotoOrientation);

resultPhotoImgEl.addEventListener("error", () => {
  const fallbackSrc = FALLBACK_PHOTOWALK_PHOTOS[0]?.image;
  if (fallbackSrc && resultPhotoImgEl.getAttribute("src") !== fallbackSrc) {
    resultPhotoImgEl.src = fallbackSrc;
  }
  syncResultPhotoOrientation();
});

function formatHour(hour) {
  const normalized = ((Number(hour) % 24) + 24) % 24;
  return `${String(normalized).padStart(2, "0")}:00`;
}

function formatPoints(value) {
  return Number(value).toLocaleString("en-US");
}

function formatDistanceText(meters) {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2).replace(".", ",")} km`;
  }
  return `${Math.round(meters)} m`;
}

function setHour(newHour, smooth = false) {
  const clamped = Math.max(0, Math.min(23, Math.round(Number(newHour))));
  selectedHour = clamped;
  updateDrumVisualStates(clamped);

  if (hourDrumListEl) {
    const targetTop = clamped * DRUM_ITEM_HEIGHT;
    if (Math.abs(hourDrumListEl.scrollTop - targetTop) > 1) {
      isDrumScrollingProgrammatically = true;
      hourDrumListEl.scrollTo({
        top: targetTop,
        behavior: smooth ? "smooth" : "auto"
      });
      setTimeout(() => {
        isDrumScrollingProgrammatically = false;
      }, smooth ? 240 : 40);
    }
  }
}

buildHourDrum();
setHour(DEFAULT_GUESS_HOUR, false);

if (hourDrumListEl) {
  hourDrumListEl.addEventListener("scroll", () => {
    if (hourDrumListEl.scrollLeft !== 0) {
      hourDrumListEl.scrollLeft = 0;
    }
    if (hasGuessed || isDrumDragging) return;
    const rawIndex = Math.round(hourDrumListEl.scrollTop / DRUM_ITEM_HEIGHT);
    const clamped = Math.max(0, Math.min(23, rawIndex));
    if (clamped !== selectedHour) {
      selectedHour = clamped;
      updateDrumVisualStates(clamped);
    }

    if (!isDrumScrollingProgrammatically) {
      clearTimeout(drumScrollTimeout);
      drumScrollTimeout = setTimeout(() => {
        setHour(selectedHour, true);
      }, 160);
    }
  }, { passive: true });

  hourDrumListEl.addEventListener("wheel", (e) => {
    if (hasGuessed) return;
    e.preventDefault();
    drumWheelAccum += e.deltaY;
    if (Math.abs(drumWheelAccum) >= DRUM_WHEEL_THRESHOLD) {
      const steps = Math.trunc(drumWheelAccum / DRUM_WHEEL_THRESHOLD);
      drumWheelAccum -= steps * DRUM_WHEEL_THRESHOLD;
      setHour(selectedHour + steps, true);
    }
  }, { passive: false });

  hourDrumListEl.addEventListener("pointerdown", (e) => {
    if (hasGuessed) return;
    isDrumDragging = true;
    drumDragStartY = e.clientY;
    drumDragStartScrollTop = hourDrumListEl.scrollTop;
    hourDrumListEl.scrollLeft = 0;
  });

  hourDrumListEl.addEventListener("pointermove", (e) => {
    if (!isDrumDragging || hasGuessed) return;
    if (hourDrumListEl.scrollLeft !== 0) {
      hourDrumListEl.scrollLeft = 0;
    }
    const dy = (e.clientY - drumDragStartY) * DRUM_DRAG_SENSITIVITY;
    const nextScrollTop = Math.max(
      0,
      Math.min(23 * DRUM_ITEM_HEIGHT, drumDragStartScrollTop - dy)
    );
    hourDrumListEl.scrollTop = nextScrollTop;
    const previewHour = Math.max(0, Math.min(23, Math.round(nextScrollTop / DRUM_ITEM_HEIGHT)));
    if (previewHour !== selectedHour) {
      selectedHour = previewHour;
      updateDrumVisualStates(previewHour);
    }
  });

  const endDrumDrag = () => {
    if (!isDrumDragging) return;
    isDrumDragging = false;
    const rawIndex = Math.round(hourDrumListEl.scrollTop / DRUM_ITEM_HEIGHT);
    setHour(rawIndex, true);
  };

  hourDrumListEl.addEventListener("pointerup", endDrumDrag);
  hourDrumListEl.addEventListener("pointercancel", endDrumDrag);

  hourDrumListEl.addEventListener("keydown", (e) => {
    if (hasGuessed) return;
    if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      setHour(selectedHour - 1, true);
    } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      setHour(selectedHour + 1, true);
    }
  });
}

if (hourUpBtn) {
  hourUpBtn.addEventListener("click", () => {
    if (hasGuessed) return;
    setHour(selectedHour - 1, true);
  });
}

if (hourDownBtn) {
  hourDownBtn.addEventListener("click", () => {
    if (hasGuessed) return;
    setHour(selectedHour + 1, true);
  });
}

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

function clearGuessPin() {
  if (guessMarker) {
    map.removeLayer(guessMarker);
    guessMarker = null;
  }
  syncMobileMiniMap();
}

function clearResultLayers() {
  [resultGuessMarker, resultTargetMarker, resultGraceCircle, resultConnectorLine].forEach(
    (layer) => {
      if (layer) {
        resultMap.removeLayer(layer);
      }
    }
  );
  resultGuessMarker = null;
  resultTargetMarker = null;
  resultGraceCircle = null;
  resultConnectorLine = null;
}

function showGuessScreen() {
  isGameOver = false;
  if (resultScreenEl) resultScreenEl.hidden = true;
  if (finalScreenEl) finalScreenEl.hidden = true;
  if (guessScreenEl) guessScreenEl.hidden = false;
  setTimeout(() => map.invalidateSize(), 60);
}

function showResultScreen() {
  isGameOver = false;
  if (guessScreenEl) guessScreenEl.hidden = true;
  if (finalScreenEl) finalScreenEl.hidden = true;
  if (resultScreenEl) resultScreenEl.hidden = false;
  setTimeout(() => {
    resultMap.invalidateSize();
    if (resultConnectorLine) {
      resultMap.fitBounds(resultConnectorLine.getBounds().pad(0.3));
    }
  }, 80);
}

function showFinalScreen() {
  isGameOver = true;
  if (guessScreenEl) guessScreenEl.hidden = true;
  if (resultScreenEl) resultScreenEl.hidden = true;
  if (finalScreenEl) finalScreenEl.hidden = false;

  const count = roundHistory.length;
  const maxPossible = count * (MAX_LOCATION_POINTS + MAX_TIME_POINTS);
  const sumTime = roundHistory.reduce((acc, r) => acc + r.timeScore, 0);
  const sumLoc = roundHistory.reduce((acc, r) => acc + r.locScore, 0);
  const avgDist = count ? roundHistory.reduce((acc, r) => acc + r.distance, 0) / count : 0;
  const avgHour = count ? roundHistory.reduce((acc, r) => acc + r.diffHours, 0) / count : 0;

  finalTotalPtsEl.textContent = formatPoints(totalScore);
  finalMaxPtsEl.textContent = `/ ${formatPoints(maxPossible)}`;
  finalTimePtsEl.textContent = formatPoints(sumTime);
  finalLocPtsEl.textContent = formatPoints(sumLoc);
  finalAvgDistEl.textContent = formatDistanceText(avgDist);
  finalAvgHourEl.textContent = `${avgHour.toFixed(1)} h`;

  finalRoundsBodyEl.innerHTML = roundHistory
    .map(
      (r, idx) => `
        <tr>
          <td>${idx + 1}</td>
          <td>${escapeHtml(r.walkLabel)} (${escapeHtml(r.photographer)})</td>
          <td>${escapeHtml(r.actualFormatted)} (guessed ${escapeHtml(r.guessedFormatted)})</td>
          <td>${escapeHtml(formatDistanceText(r.distance))}</td>
          <td class="pts-col">+${escapeHtml(formatPoints(r.roundScore))}</td>
        </tr>
      `
    )
    .join("");
}

function loadRound(index) {
  const sessionPhotos = getSessionPhotos();
  if (sessionPhotos.length === 0) return;
  const safeIndex = ((index % sessionPhotos.length) + sessionPhotos.length) % sessionPhotos.length;
  currentIndex = safeIndex;

  const photo = sessionPhotos[currentIndex];
  hasGuessed = false;
  pendingLatLng = null;

  clearGuessPin();
  clearResultLayers();
  resetPhotoViewport();
  setHour(DEFAULT_GUESS_HOUR, false);
  setDrumDisabled(false);

  showGuessScreen();
  map.setView(STOCKHOLM_CENTER, 12);

  roundLabelEl.textContent = `${currentIndex + 1} / ${sessionPhotos.length}`;

  const imgPath = normalizeImagePath(photo.image);
  if (photoPhotographerEl) {
    photoPhotographerEl.textContent = photo.photographer || "Unknown Photographer";
  }
  if (photoFrameEl) {
    photoFrameEl.classList.remove("is-vertical");
  }
  isCurrentPhotoVertical = false;
  photoImgEl.src = imgPath;
  photoImgEl.alt = `${photo.photographer} — ${photo.walkLabel}`;
  if (mobileMapPhotoImg) {
    mobileMapPhotoImg.src = imgPath;
    mobileMapPhotoImg.alt = `${photo.photographer} — ${photo.walkLabel}`;
  }
  if (resultPhotoCardEl) {
    resultPhotoCardEl.classList.remove("is-vertical");
  }
  resultPhotoImgEl.src = imgPath;
  resultPhotoImgEl.alt = `${photo.photographer} — ${photo.walkLabel}`;
  if (resultPhotoImgEl.complete) {
    syncResultPhotoOrientation();
  }
  syncMobileMiniMap();

  pinStateEl.textContent = "Click map to pin";
  pinStateEl.classList.remove("is-ready");
  statusTextEl.textContent =
    "Pick an hour on the dial and place a pin on the map. Shortcuts: M expand map · Enter confirm.";

  guessBtn.disabled = true;
}

function restartGame() {
  totalScore = 0;
  roundHistory = [];
  roundQueue = buildSessionRoundQueue(activePhotos);
  totalScoreEl.textContent = "0";
  if (typeof setMapExpanded === "function") {
    setMapExpanded(false);
  }
  loadRound(0);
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
  syncMobileMiniMap();
});

function submitGuess() {
  if (!pendingLatLng || hasGuessed) return;
  hasGuessed = true;

  setDrumDisabled(true);

  const photo = getSessionPhotos()[currentIndex];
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
  totalScoreEl.textContent = formatPoints(totalScore);

  const actualFormatted = photo.timeLabel || formatHour(actualHour);
  const guessedFormatted = formatHour(selectedHour);

  roundHistory.push({
    walkLabel: photo.walkLabel,
    photographer: photo.photographer,
    actualFormatted,
    guessedFormatted,
    distance,
    diffHours,
    locScore,
    timeScore,
    roundScore
  });

  resultCreditEl.textContent = photo.photographer || "Unknown Photographer";
  if (resultInstagramEl) {
    const igInfo = parseInstagramLink(photo.instagram);
    if (igInfo) {
      resultInstagramEl.textContent = igInfo.handle;
      resultInstagramEl.href = igInfo.url;
      resultInstagramEl.hidden = false;
    } else {
      resultInstagramEl.textContent = "";
      resultInstagramEl.removeAttribute("href");
      resultInstagramEl.hidden = true;
    }
  }
  resultWalkTitleEl.textContent = photo.walkLabel;
  resultActualTimeEl.textContent = actualFormatted;
  resultTimeDiffEl.textContent =
    diffHours === 0
      ? `Exact hour (guessed ${guessedFormatted})`
      : `You were ${diffHours} ${diffHours === 1 ? "hour" : "hours"} off (guessed ${guessedFormatted})`;

  resultDistanceCaptionEl.textContent = `Your guess was ${formatDistanceText(distance)} from the exact spot`;

  resultTimePtsEl.textContent = formatPoints(timeScore);
  resultLocPtsEl.textContent = formatPoints(locScore);
  resultTotalPtsEl.textContent = formatPoints(roundScore);

  nextBtn.textContent = currentIndex < getSessionPhotos().length - 1 ? "Next Round" : "See Final Score";

  clearResultLayers();
  const targetLatLng = L.latLng(photo.lat, photo.lng);

  resultGuessMarker = L.circleMarker(pendingLatLng, {
    radius: 7,
    color: "#0E0E0E",
    fillColor: "#0E0E0E",
    fillOpacity: 1,
    weight: 2
  }).addTo(resultMap);

  resultTargetMarker = L.circleMarker(targetLatLng, {
    radius: 8,
    color: "#0E0E0E",
    fillColor: "#6E3B1C",
    fillOpacity: 0.95,
    weight: 2
  }).addTo(resultMap);

  resultGraceCircle = L.circle(targetLatLng, {
    radius: GRACE_RADIUS_METERS,
    color: "#6E3B1C",
    fillColor: "#6E3B1C",
    fillOpacity: 0.2,
    weight: 2
  }).addTo(resultMap);

  resultConnectorLine = L.polyline([pendingLatLng, targetLatLng], {
    color: "#0E0E0E",
    weight: 2,
    dashArray: "5, 6"
  }).addTo(resultMap);

  showResultScreen();
}

function advanceRound() {
  if (!hasGuessed) return;
  if (currentIndex < getSessionPhotos().length - 1) {
    loadRound(currentIndex + 1);
  } else {
    showFinalScreen();
  }
}

guessBtn.addEventListener("click", submitGuess);
nextBtn.addEventListener("click", advanceRound);
if (playAgainBtn) {
  playAgainBtn.addEventListener("click", restartGame);
}

document.addEventListener("keydown", (e) => {
  if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) {
    return;
  }

  if (isGameOver) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      restartGame();
    }
    return;
  }

  if (!hasGuessed && pendingLatLng && e.key === "Enter") {
    e.preventDefault();
    submitGuess();
    return;
  }

  if (hasGuessed && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    advanceRound();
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
  } else if (e.key === "m" || e.key === "M") {
    e.preventDefault();
    setMapExpanded(!isMapExpanded);
  }
});

async function initGame() {
  activePhotos = await loadPhotowalkPhotos("data/photos.csv");
  roundQueue = buildSessionRoundQueue(activePhotos);
  restartGame();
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
const ZOOM_STEP = 1.22;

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
  if (!photoStageEl || scale <= 1.0001) {
    return { x: 0, y: 0 };
  }

  const stageRect = photoStageEl.getBoundingClientRect();
  const imgRect = photoImgEl ? photoImgEl.getBoundingClientRect() : stageRect;
  const stageWidth = stageRect.width || photoStageEl.clientWidth;
  const stageHeight = stageRect.height || photoStageEl.clientHeight;
  const baseWidth = (photoImgEl && photoImgEl.clientWidth) || imgRect.width || stageWidth;
  const baseHeight = (photoImgEl && photoImgEl.clientHeight) || imgRect.height || stageHeight;

  if (!stageWidth || !stageHeight || !baseWidth || !baseHeight) {
    return { x: 0, y: 0 };
  }

  const scaledWidth = baseWidth * scale;
  const scaledHeight = baseHeight * scale;
  const baseOffsetLeft = Math.max(0, (stageWidth - baseWidth) / 2);
  const baseOffsetTop = Math.max(0, (stageHeight - baseHeight) / 2);

  let minX;
  let maxX;
  if (scaledWidth <= stageWidth) {
    const centeredLeft = (stageWidth - scaledWidth) / 2;
    minX = maxX = centeredLeft - baseOffsetLeft;
  } else {
    minX = stageWidth - baseOffsetLeft - scaledWidth;
    maxX = -baseOffsetLeft;
  }

  let minY;
  let maxY;
  if (scaledHeight <= stageHeight) {
    const centeredTop = (stageHeight - scaledHeight) / 2;
    minY = maxY = centeredTop - baseOffsetTop;
  } else {
    minY = stageHeight - baseOffsetTop - scaledHeight;
    maxY = -baseOffsetTop;
  }

  return {
    x: Math.max(minX, Math.min(maxX, tx)),
    y: Math.max(minY, Math.min(maxY, ty))
  };
}

function applyPhotoTransform() {
  if (!photoCanvasEl) return;

  if (photoScale <= 1.0001) {
    photoScale = 1;
    photoTranslateX = 0;
    photoTranslateY = 0;
  } else {
    const clamped = clampPhotoPan(photoTranslateX, photoTranslateY, photoScale);
    photoTranslateX = clamped.x;
    photoTranslateY = clamped.y;
  }

  photoCanvasEl.style.transform = `translate3d(${photoTranslateX}px, ${photoTranslateY}px, 0) scale(${photoScale})`;

  if (photoStageEl) {
    photoStageEl.classList.toggle("is-zoomed", photoScale > 1.0001);
  }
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
  pinchStartMidClient = null;
  if (photoStageEl) {
    photoStageEl.classList.remove("is-panning");
    photoStageEl.classList.remove("is-zoomed");
  }
  applyPhotoTransform();
}

function zoomPhotoAtClientPoint(targetScale, clientX, clientY) {
  if (!photoStageEl) return;
  const clampedScale = Math.max(MIN_PHOTO_ZOOM, Math.min(MAX_PHOTO_ZOOM, targetScale));

  if (clampedScale <= 1.0001) {
    resetPhotoViewport();
    return;
  }

  const rect = photoStageEl.getBoundingClientRect();
  const focusX = clientX != null ? clientX - rect.left : rect.width / 2;
  const focusY = clientY != null ? clientY - rect.top : rect.height / 2;

  const scaleRatio = clampedScale / photoScale;
  photoTranslateX = focusX - (focusX - photoTranslateX) * scaleRatio;
  photoTranslateY = focusY - (focusY - photoTranslateY) * scaleRatio;
  photoScale = clampedScale;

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

const TRACKPAD_WHEEL_SENSITIVITY = 0.0014;
const MAX_WHEEL_DELTA = 140;

function handleWheelZoom(e) {
  e.preventDefault();
  e.stopPropagation();
  const rawDelta = e.deltaY;
  if (!rawDelta) return;

  // Normalize deltaMode (0 = pixels / trackpad, 1 = lines, 2 = pages) and clamp spikes
  const unitScale = e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? 320 : 1;
  const clampedDelta = Math.max(-MAX_WHEEL_DELTA, Math.min(MAX_WHEEL_DELTA, rawDelta * unitScale));

  // Smooth exponential scaling proportional to wheel/trackpad delta so trackpads feel gentle and controlled
  const factor = Math.exp(-clampedDelta * TRACKPAD_WHEEL_SENSITIVITY);
  zoomPhotoAtClientPoint(photoScale * factor, e.clientX, e.clientY);
}

if (photoStageEl) {
  photoStageEl.addEventListener("wheel", handleWheelZoom, { passive: false });
}
const photoFrameEl = document.getElementById("photo-frame");
let isCurrentPhotoVertical = false;

function syncGuessPhotoOrientation() {
  if (!photoImgEl) return false;
  const w = photoImgEl.naturalWidth;
  const h = photoImgEl.naturalHeight;
  const vertical = Boolean(w && h && h > w);
  isCurrentPhotoVertical = vertical;
  if (photoFrameEl) {
    photoFrameEl.classList.toggle("is-vertical", vertical);
  }
  return vertical;
}

let autoExpandedPhotoSrc = null;

if (photoImgEl) {
  photoImgEl.addEventListener("wheel", handleWheelZoom, { passive: false });
  photoImgEl.addEventListener("load", () => {
    resetPhotoViewport();
    const vertical = syncGuessPhotoOrientation();
    const currentSrc = photoImgEl.getAttribute("src") || "";
    if (vertical && typeof setMapExpanded === "function" && autoExpandedPhotoSrc !== currentSrc) {
      autoExpandedPhotoSrc = currentSrc;
      setMapExpanded(true);
    }
  });
}

if (photoStageEl) {
  photoStageEl.addEventListener("pointerdown", (e) => {
    if (e.target && e.target.closest(".photo-zoom-hud")) return;
    if (photoScale <= 1.0001) return;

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

    if (!isPointerDown || photoScale <= 1.0001) return;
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

  photoStageEl.addEventListener("dblclick", (e) => {
    if (e.target && e.target.closest(".photo-zoom-hud")) return;
    if (photoScale > 1.05) {
      resetPhotoViewport();
    } else {
      zoomPhotoAtClientPoint(2.2, e.clientX, e.clientY);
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


window.addEventListener("resize", () => {
  applyPhotoTransform();
  if (typeof map !== "undefined" && map && typeof map.invalidateSize === "function") {
    map.invalidateSize();
  }
});

resetPhotoViewport();


// --- Player-Controlled Map Expand / Shrink Toggle ---
const workspaceEl = document.getElementById("workspace");
const mapExpandBtn = document.getElementById("map-expand-btn");
let isMapExpanded = false;
let mapResizeTimerA = null;
let mapResizeTimerB = null;

function setMapExpanded(expanded) {
  clearTimeout(mapResizeTimerA);
  clearTimeout(mapResizeTimerB);
  isMapExpanded = Boolean(expanded);
  if (workspaceEl) {
    workspaceEl.classList.toggle("is-map-expanded", isMapExpanded);
    if (isMapExpanded && window.innerWidth > 920) {
      const rect = workspaceEl.getBoundingClientRect();
      if (rect.top < 8) {
        window.scrollBy({ top: rect.top - 12, behavior: "smooth" });
      }
    }
  }
  document.body.style.overflow = isMapExpanded && window.innerWidth <= 920 ? "hidden" : "";
  if (mapExpandBtn) {
    mapExpandBtn.textContent = isMapExpanded ? "Shrink Map" : "Expand Map";
    mapExpandBtn.setAttribute("aria-expanded", String(isMapExpanded));
  }
  // Recalculate Leaflet tiles & photo pan bounds cleanly during & after CSS transition
  mapResizeTimerA = setTimeout(() => {
    map.invalidateSize();
    syncMobileMiniMap();
    syncGuessPhotoOrientation();
    applyPhotoTransform();
  }, 60);
  mapResizeTimerB = setTimeout(() => {
    map.invalidateSize();
    syncMobileMiniMap();
    syncGuessPhotoOrientation();
    applyPhotoTransform();
  }, 250);
}

if (mapExpandBtn) {
  mapExpandBtn.addEventListener("click", () => {
    setMapExpanded(!isMapExpanded);
  });
}

if (mobileMinimapBtn) {
  mobileMinimapBtn.addEventListener("click", () => {
    setMapExpanded(true);
  });
}

if (mobileMapPhotoPip) {
  mobileMapPhotoPip.addEventListener("click", () => {
    setMapExpanded(false);
  });
}


setMapExpanded(false);
