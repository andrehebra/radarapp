// airportOverlay.js
// Simple Orlando-area airport overlay for SkyScope

const SCOPE_CENTER = {
  lat: 28.5455,
  lon: -81.3329,
  id: "KORL"
};

// Airports within roughly 50 NM of KORL with K identifiers
const AIRPORTS = [
  { id: "KORL", name: "Orlando Executive", lat: 28.545500, lon: -81.332901 },
  { id: "KMCO", name: "Orlando Intl", lat: 28.429399, lon: -81.308998 },
  { id: "KSFB", name: "Orlando Sanford", lat: 28.774277, lon: -81.234626 },
  { id: "KISM", name: "Kissimmee Gateway", lat: 28.289801, lon: -81.437103 },
  { id: "KX04", name: "Orlando Apopka", lat: 28.707199, lon: -81.581703 },
  { id: "KX21", name: "Arthur Dunn Air Park", lat: 28.622633, lon: -80.835257 },
  { id: "KTIX", name: "Space Coast Regional", lat: 28.514799, lon: -80.799202 },
  { id: "KX23", name: "Umatilla Municipal", lat: 28.924286, lon: -81.651826 },
  { id: "KLEE", name: "Leesburg Intl", lat: 28.823099, lon: -81.808701 },
  { id: "KDED", name: "DeLand Municipal", lat: 29.066999, lon: -81.283798 },
  { id: "KX50", name: "Massey Ranch", lat: 28.978901, lon: -80.925102 },
  { id: "KTTS", name: "Space Florida LLF", lat: 28.615000, lon: -80.694504 },
  { id: "KCOI", name: "Merritt Island", lat: 28.341600, lon: -80.685501 },
  { id: "KGIF", name: "Winter Haven", lat: 28.062901, lon: -81.753304 },
  { id: "KEVB", name: "New Smyrna Beach", lat: 29.055700, lon: -80.948898 },
  { id: "KXMR", name: "Cape Canaveral Skid Strip", lat: 28.467600, lon: -80.566597 },
  { id: "KDAB", name: "Daytona Beach Intl", lat: 29.182550, lon: -81.059464 },
  { id: "KX07", name: "Lake Wales Municipal", lat: 27.893801, lon: -81.620399 },
  { id: "KCOF", name: "Patrick SFB", lat: 28.234900, lon: -80.610100 },
  { id: "KBOW", name: "Bartow Executive", lat: 27.943399, lon: -81.783401 },
  { id: "KMLB", name: "Melbourne Orlando Intl", lat: 28.102009, lon: -80.641088 },
  { id: "K2RR", name: "River Ranch Resort", lat: 27.782200, lon: -81.205299 },
  { id: "KOMN", name: "Ormond Beach Municipal", lat: 29.300600, lon: -81.113602 },
  { id: "KZPH", name: "Zephyrhills Municipal", lat: 28.228201, lon: -82.155899 },
  { id: "KLAL", name: "Lakeland Linder Intl", lat: 27.989267, lon: -82.020715 }
];

// Airports that should appear larger / brighter on the living room display
const PRIMARY_AIRPORTS = new Set([
  "KORL",
  "KMCO",
  "KSFB",
  "KISM",
  "KLEE",
  "KTIX",
  "KDAB",
  "KMLB",
  "KLAL"
]);

const RUNWAYS_BY_AIRPORT = {
  KORL: [
    { id: "7/25", headingTrue: 67 },
    { id: "13/31", headingTrue: 131 }
  ],
  KMCO: [
    { id: "18L/36R", headingTrue: 179 },
    { id: "18R/36L", headingTrue: 179 },
    { id: "17R/35L", headingTrue: 179 },
    { id: "17L/35R", headingTrue: 179 }
  ],
  KSFB: [
    { id: "9L/27R", headingTrue: 90 },
    { id: "9C/27C", headingTrue: 90 },
    { id: "9R/27L", headingTrue: 90 },
    { id: "18/36", headingTrue: 180 }
  ],
  KISM: [
    { id: "15/33", headingTrue: 148 },
    { id: "6/24", headingTrue: 58 }
  ],
  KLEE: [
    { id: "13/31", headingTrue: 130 },
    { id: "4/22", headingTrue: 35 }
  ],
  KTIX: [
    { id: "18/36", headingTrue: 179 },
    { id: "9/27", headingTrue: 89 }
  ],
  KDAB: [
    { id: "7L/25R", headingTrue: 70 },
    { id: "7R/25L", headingTrue: 70 },
    { id: "16/34", headingTrue: 157 }
  ],
  KMLB: [
    { id: "9R/27L", headingTrue: 87 },
    { id: "9L/27R", headingTrue: 87 },
    { id: "5/23", headingTrue: 42 }
  ],
  KLAL: [
    { id: "10/28", headingTrue: 90 },
    { id: "5/23", headingTrue: 45 },
    { id: "8/26", headingTrue: 90 }
  ]
};

const OVERLAY_FONT = "Inter, SF Pro Display, SF Pro Text, Segoe UI, Roboto, Helvetica, Arial, sans-serif";
const AIRPORT_LABEL_PURPLE = "rgba(198, 150, 255, 0.78)";
const AIRPORT_LABEL_PURPLE_DIM = "rgba(198, 150, 255, 0.52)";

function latLonToXY(lat, lon, viewport) {
  if (typeof viewport.project === "function") {
    const point = viewport.project(lat, lon);

    if (point) {
      return point;
    }
  }

  const centerLat = SCOPE_CENTER.lat;
  const centerLon = SCOPE_CENTER.lon;

  const w = viewport.width;
  const h = viewport.height;

  const centerX = w / 2;
  const centerY = h / 2;

  // Nautical-mile approximation
  const nmPerDegreeLat = 60;
  const nmPerDegreeLon = 60 * Math.cos(centerLat * Math.PI / 180);

  const dxNm = (lon - centerLon) * nmPerDegreeLon;
  const dyNm = (lat - centerLat) * nmPerDegreeLat;

  const rangeNm = viewport.rangeNm || 50;
  const rangeSize = viewport.rangeSize || Math.min(viewport.rangeW, viewport.rangeH);
  const pixelsPerNm = (rangeSize / 2) / rangeNm;
  const x = centerX + dxNm * pixelsPerNm;
  const y = centerY - dyNm * pixelsPerNm;

  return { x, y };
}

function drawAirportOverlay(ctx, viewport) {
  drawAirportPoints(ctx, viewport);
}

function drawScopeGrid(ctx, viewport) {
  const w = viewport.width;
  const h = viewport.height;
  const scale = viewport.scale || 1;

  const cx = w / 2;
  const cy = h / 2;

  const rangeSize = viewport.rangeSize || Math.min(
    viewport.rangeW || Math.min(w, h) * 0.92,
    viewport.rangeH || Math.min(w, h) * 0.92
  );

  ctx.save();

  // Subtle background grid
  ctx.strokeStyle = "rgba(120, 160, 190, 0.07)";
  ctx.lineWidth = 1;

  const gridSpacing = 75 * scale;

  for (let x = cx % gridSpacing; x < w; x += gridSpacing) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  for (let y = cy % gridSpacing; y < h; y += gridSpacing) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Range rings
  ctx.strokeStyle = "rgba(120, 180, 210, 0.13)";
  ctx.lineWidth = 1;

  const selectedRangeNm = viewport.rangeNm || 50;

  [10, 20, 30, 40, 50].forEach((rangeNm) => {
    if (rangeNm > selectedRangeNm) return;

    const ringSize = (rangeNm / selectedRangeNm) * rangeSize;

    ctx.beginPath();
    ctx.rect(cx - ringSize / 2, cy - ringSize / 2, ringSize, ringSize);
    ctx.stroke();

    ctx.fillStyle = "rgba(150, 185, 210, 0.35)";
    ctx.font = `500 ${12 * scale}px ${OVERLAY_FONT}`;
    ctx.fillText(`${rangeNm}`, cx + ringSize / 2 + 6 * scale, cy - 5 * scale);
  });

  ctx.restore();
}

function drawAirportPoints(ctx, viewport) {
  ctx.save();

  AIRPORTS.forEach((airport) => {
    const { x, y } = latLonToXY(airport.lat, airport.lon, viewport);

    const isPrimary = PRIMARY_AIRPORTS.has(airport.id);
    const isCenter = airport.id === "KORL";
    const scale = viewport.scale || 1;

    // Skip if offscreen
    if (x < -50 || x > viewport.width + 50 || y < -50 || y > viewport.height + 50) {
      return;
    }

    drawRunways(ctx, x, y, airport.id, viewport);

    if (!isPrimary) {
      const markerSize = 4.5 * scale;

      ctx.strokeStyle = "rgba(130, 155, 170, 0.5)";
      ctx.lineWidth = 1 * scale;
      ctx.strokeRect(x - markerSize / 2, y - markerSize / 2, markerSize, markerSize);
    }

    // Airport label
    ctx.font = isPrimary
      ? `600 ${13 * scale}px ${OVERLAY_FONT}`
      : `500 ${11 * scale}px ${OVERLAY_FONT}`;
    ctx.fillStyle = isCenter
      ? "rgba(220, 176, 255, 0.92)"
      : isPrimary
        ? AIRPORT_LABEL_PURPLE
        : AIRPORT_LABEL_PURPLE_DIM;

    ctx.textAlign = "center";
    const labelYOffset = isPrimary ? 28 * scale : 16 * scale;
    ctx.fillText(airport.id, x, y + labelYOffset);

    // Small airport name only for primary airports
    if (isPrimary) {
      ctx.font = `500 ${10 * scale}px ${OVERLAY_FONT}`;
      ctx.fillStyle = "rgba(150, 170, 180, 0.45)";
      ctx.fillText(airport.name.toUpperCase(), x, y + labelYOffset + 13 * scale);
    }
  });

  ctx.textAlign = "start";
  ctx.restore();
}

function drawRunways(ctx, x, y, airportId, viewport) {
  const runways = RUNWAYS_BY_AIRPORT[airportId];
  if (!runways) return;

  const scale = viewport.scale || 1;
  const runwayLength = 34 * scale;
  const parallelSpacing = 5.5 * scale;
  const groupedRunways = new Map();

  runways.forEach((runway) => {
    const key = Math.round(runway.headingTrue);
    const group = groupedRunways.get(key) || [];
    group.push(runway);
    groupedRunways.set(key, group);
  });

  ctx.save();
  ctx.shadowColor = "rgba(205, 230, 240, 0.12)";
  ctx.shadowBlur = 2 * scale;

  groupedRunways.forEach((group) => {
    group.forEach((runway, index) => {
      const parallelOffset = (index - (group.length - 1) / 2) * parallelSpacing;
      const headingRad = runway.headingTrue * Math.PI / 180;
      const dx = Math.sin(headingRad);
      const dy = -Math.cos(headingRad);
      const perpendicularX = Math.cos(headingRad);
      const perpendicularY = Math.sin(headingRad);
      const centerX = x + perpendicularX * parallelOffset;
      const centerY = y + perpendicularY * parallelOffset;

      ctx.strokeStyle = "rgba(0, 0, 0, 0.42)";
      ctx.lineWidth = 2.2 * scale;
      ctx.beginPath();
      ctx.moveTo(
        centerX - dx * runwayLength / 2,
        centerY - dy * runwayLength / 2
      );
      ctx.lineTo(
        centerX + dx * runwayLength / 2,
        centerY + dy * runwayLength / 2
      );
      ctx.stroke();

      ctx.strokeStyle = airportId === "KORL"
        ? "rgba(255, 222, 145, 0.74)"
        : "rgba(195, 220, 232, 0.62)";
      ctx.lineWidth = 1.15 * scale;
      ctx.beginPath();
      ctx.moveTo(
        centerX - dx * runwayLength / 2,
        centerY - dy * runwayLength / 2
      );
      ctx.lineTo(
        centerX + dx * runwayLength / 2,
        centerY + dy * runwayLength / 2
      );
      ctx.stroke();
    });
  });

  ctx.restore();
}
