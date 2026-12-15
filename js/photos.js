const FALLBACK_PHOTOWALK_PHOTOS = [
  {
    id: "walk-16-01",
    image: "assets/photos/haralambo1.jpg",
    walkLabel: "Stockholm Photowalk Vol. 16",
    photographer: "Haralambos Amanatiadis",
    hour: 7,
    timeLabel: "07:00",
    lat: 59.31298914,
    lng: 18.07373727
  },
  {
    id: "walk-16-02",
    image: "assets/photos/pietro1.jpg",
    walkLabel: "Stockholm Photowalk Vol. 16",
    photographer: "Pietro Amaral",
    hour: 7,
    timeLabel: "07:00",
    lat: 59.30326376,
    lng: 18.07923497
  },
  {
    id: "walk-15-01",
    image: "assets/photos/haralambo2.jpg",
    walkLabel: "Stockholm Photowalk Vol. 16",
    photographer: "Haralambos Amanatiadis",
    hour: 7,
    timeLabel: "07:00",
    lat: 59.33158011,
    lng: 18.08962928
  }
];

function normalizeImagePath(rawPath) {
  const cleaned = String(rawPath || "").trim().replace(/^["']|["']$/g, "");
  if (!cleaned) return "assets/photos/haralambo1.jpg";
  if (/^(https?:\/\/|\.\/|\/)/i.test(cleaned) || cleaned.startsWith("assets/")) {
    return cleaned;
  }
  return `assets/photos/${cleaned}`;
}

function parseBooleanActive(val) {
  if (typeof val === "boolean") return val;
  if (val === undefined || val === null || String(val).trim() === "") return true;
  const normalized = String(val).trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

function parseCsvLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    const next = line[i + 1];

    if (ch === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

function parsePhotosCsv(csvText) {
  const lines = csvText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const records = [];

  for (let i = 1; i < lines.length; i += 1) {
    const values = parseCsvLine(lines[i]);
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = (values[idx] ?? "").trim();
    });

    if (!parseBooleanActive(row.active)) continue;

    const hourNum = Number(row.hour);
    const validHour = Number.isFinite(hourNum)
      ? Math.max(0, Math.min(23, Math.round(hourNum)))
      : 12;

    const latNum = Number(row.lat);
    const lngNum = Number(row.lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) continue;

    const formattedHour = `${String(validHour).padStart(2, "0")}:00`;
    const rawInstagram =
      row.instagram ||
      row.instagram_url ||
      row.instagram_handle ||
      row.ig ||
      row.ig_handle ||
      "";
    records.push({
      id: row.id || `photo-${i}`,
      image: normalizeImagePath(row.image_path || row.image),
      walkLabel: row.walk_label || row.walklabel || "Stockholm Photo Walks",
      photographer: row.photographer || "Unknown Photographer",
      instagram: rawInstagram.trim(),
      hour: validHour,
      timeLabel: row.time_label || row.timelabel || formattedHour,
      lat: latNum,
      lng: lngNum
    });
  }

  return records;
}

async function loadPhotowalkPhotos(csvUrl = "data/photos.csv") {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;
  try {
    const response = await fetch(`${csvUrl}?t=${Date.now()}`, {
      cache: "no-store",
      signal: controller ? controller.signal : undefined
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const text = await response.text();
    const parsed = parsePhotosCsv(text);
    if (parsed.length > 0) {
      return parsed;
    }
  } catch (err) {
    console.warn("Using fallback photos list:", err);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
  return FALLBACK_PHOTOWALK_PHOTOS;
}
