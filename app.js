const canvas = document.getElementById("radar");
const ctx = canvas.getContext("2d");
const mapEl = document.getElementById("map");

const aircraftCount = document.getElementById("aircraft-count");
const dataStatus = document.getElementById("data-status");
const lastUpdated = document.getElementById("last-updated");
const fullscreenLocalTime = document.getElementById("fullscreen-local-time");
const fullscreenUtcTime = document.getElementById("fullscreen-utc-time");
const uiToggle = document.getElementById("ui-toggle");
const fullscreenToggle = document.getElementById("fullscreen-toggle");
const aoaToggle = document.getElementById("aoa-toggle");
const ops121Toggle = document.getElementById("ops121-toggle");
const aoaGroundPanel = document.getElementById("aoa-ground-panel");
const aoaGroundCount = document.getElementById("aoa-ground-count");
const aoaGroundList = document.getElementById("aoa-ground-list");
const targets = document.getElementById("targets");

const AIRCRAFT_REFRESH_MS = 30000;
const AIRCRAFT_DATA_RANGE_NM = 100;
const AIRCRAFT_SMOOTH_MS = 8000;
const MAX_EXTRAPOLATION_SECONDS = 18;
const EARTH_RADIUS_NM = 3440.065;
const TRAJECTORY_MINUTES = 0.75;
const MAX_TRAJECTORY_NM = 3;
const OUTER_TRAFFIC_MAX = 48;
const OUTER_TRAFFIC_INSET = 14;
const EDGE_PADDING = 42;
const RADAR_DRAW_SCALE = 1;
const MAP_CENTER = {
  lat: 28.5455,
  lon: -81.3329
};
const LEAFLET_ZOOM_BY_RANGE_NM = {
  10: 12,
  25: 11,
  50: 10
};
const CANVAS_FONT = "Inter, SF Pro Display, SF Pro Text, Segoe UI, Roboto, Helvetica, Arial, sans-serif";
const RADAR_MINT = "#ffffffff";
const RADAR_MINT_SOFT = "rgba(255, 255, 255, 1)";
const RADAR_MINT_DIM = "rgba(255, 255, 255, 1)";
const AIRCRAFT_CYAN = "#43c3ff";
const AIRCRAFT_CYAN_DIM = "rgba(67, 195, 255, 0.46)";
const AIRCRAFT_LABEL_BLUE = "rgba(67, 195, 255, 0.92)";
const AOA_TAIL_NUMBERS = new Set([
  "N174TH",
  "N52522",
  "N24108",
  "N6064R",
  "N464ER",
  "N55297"
]);
const AOA_FLEET = Array.from(AOA_TAIL_NUMBERS);
const OPS_121_CALLSIGN_PREFIXES = [
  "JBU",
  "DAL",
  "AAL",
  "UPS",
  "SWA",
  "UAL",
];

let planes = [];
let radarRangeNm = 50;
let aoaFilterEnabled = false;
let ops121Hidden = false;
let radarWidth = 1600;
let radarHeight = 900;
let radarScale = RADAR_DRAW_SCALE;
let controlsHideTimer = null;
let aircraftRefreshTimer = null;
let leafletMap = null;
let leafletViewState = null;

function resizeRadar() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const nextWidth = Math.max(1, Math.round(rect.width || window.innerWidth));
  const nextHeight = Math.max(1, Math.round(rect.height || window.innerHeight));
  const pixelWidth = Math.round(nextWidth * dpr);
  const pixelHeight = Math.round(nextHeight * dpr);

  radarWidth = nextWidth;
  radarHeight = nextHeight;
  radarScale = RADAR_DRAW_SCALE;

  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  updateLeafletMap();
  drawRadar();
}

function getLeafletZoomForRange() {
  return LEAFLET_ZOOM_BY_RANGE_NM[radarRangeNm] || LEAFLET_ZOOM_BY_RANGE_NM[50];
}

function initLeafletMap() {
  if (!mapEl || leafletMap || typeof L === "undefined") {
    return;
  }

  leafletMap = L.map(mapEl, {
    attributionControl: true,
    boxZoom: false,
    center: [MAP_CENTER.lat, MAP_CENTER.lon],
    doubleClickZoom: false,
    dragging: false,
    keyboard: false,
    scrollWheelZoom: false,
    tap: false,
    touchZoom: false,
    zoom: getLeafletZoomForRange(),
    zoomControl: false
  });

  L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
    attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
    maxZoom: 19
  }).addTo(leafletMap);
}

function updateLeafletMap() {
  initLeafletMap();

  if (!leafletMap) {
    return;
  }

  const nextViewState = {
    width: radarWidth,
    height: radarHeight,
    rangeNm: radarRangeNm,
    zoom: getLeafletZoomForRange()
  };
  const sizeChanged = !leafletViewState ||
    leafletViewState.width !== nextViewState.width ||
    leafletViewState.height !== nextViewState.height;
  const viewChanged = !leafletViewState ||
    leafletViewState.rangeNm !== nextViewState.rangeNm ||
    leafletViewState.zoom !== nextViewState.zoom;

  if (sizeChanged) {
    leafletMap.invalidateSize();
  }

  if (viewChanged) {
    leafletMap.setView(
      [MAP_CENTER.lat, MAP_CENTER.lon],
      nextViewState.zoom,
      { animate: false }
    );
  }

  leafletViewState = nextViewState;
}

function destinationFromCenter(distanceNm, bearingDeg) {
  return destinationLatLng(MAP_CENTER.lat, MAP_CENTER.lon, distanceNm, bearingDeg);
}

function destinationLatLng(lat, lon, distanceNm, bearingDeg) {
  const angularDistance = distanceNm / EARTH_RADIUS_NM;
  const bearingRad = bearingDeg * Math.PI / 180;
  const latRad = lat * Math.PI / 180;
  const lonRad = lon * Math.PI / 180;
  const destinationLatRad = Math.asin(
    Math.sin(latRad) * Math.cos(angularDistance) +
    Math.cos(latRad) * Math.sin(angularDistance) * Math.cos(bearingRad)
  );
  const destinationLonRad = lonRad + Math.atan2(
    Math.sin(bearingRad) * Math.sin(angularDistance) * Math.cos(latRad),
    Math.cos(angularDistance) - Math.sin(latRad) * Math.sin(destinationLatRad)
  );

  return {
    lat: destinationLatRad * 180 / Math.PI,
    lon: ((destinationLonRad * 180 / Math.PI + 540) % 360) - 180
  };
}

function latLngToCanvasPoint(latLng) {
  if (!leafletMap) {
    return null;
  }

  const point = leafletMap.latLngToContainerPoint([latLng.lat, latLng.lon]);

  return {
    x: point.x,
    y: point.y
  };
}

function planeToCanvasPoint(plane) {
  const latLng = getPlaneLatLng(plane);

  if (!latLng) {
    return null;
  }

  return latLngToCanvasPoint(latLng);
}

function getPlaneLatLng(plane) {
  if (hasNumber(plane.lat) && hasNumber(plane.lon)) {
    return {
      lat: plane.lat,
      lon: plane.lon
    };
  }

  if (!hasNumber(plane.distance_nm) || !hasNumber(plane.bearing_deg)) {
    return null;
  }

  return destinationFromCenter(plane.distance_nm, plane.bearing_deg);
}

function formatTime(date, timeZone) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone
  }).format(date);
}

function updateClock() {
  const now = new Date();
  const utcTime = formatTime(now, "UTC");
  const localTime = formatTime(now);

  if (lastUpdated) {
    lastUpdated.textContent = `UTC ${utcTime} / LOCAL ${localTime}`;
  }
  fullscreenLocalTime.textContent = localTime;
  fullscreenUtcTime.textContent = `UTC ${utcTime}`;
}

function updateFullscreenButton() {
  fullscreenToggle.textContent = document.fullscreenElement ? "EXIT" : "FULL";
}

function showFullscreenControls() {
  document.body.classList.add("controls-visible");
  window.clearTimeout(controlsHideTimer);

  if (document.fullscreenElement) {
    controlsHideTimer = window.setTimeout(() => {
      document.body.classList.remove("controls-visible");
    }, 2800);
  }
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
  } catch (err) {
    console.error("Failed to toggle fullscreen", err);
  }
}

function drawRadar() {
  updateLeafletMap();

  const w = radarWidth;
  const h = radarHeight;
  const centerPoint = latLngToCanvasPoint(MAP_CENTER) || { x: w / 2, y: h / 2 };
  const cx = centerPoint.x;
  const cy = centerPoint.y;
  const padding = EDGE_PADDING * radarScale;
  const rangeW = Math.max(1, w - padding * 2);
  const rangeH = Math.max(1, h - padding * 2);
  const halfViewportW = rangeW / 2;
  const halfViewportH = rangeH / 2;

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = RADAR_MINT;
  ctx.beginPath();
  ctx.arc(cx, cy, 5 * radarScale, 0, Math.PI * 2);
  ctx.fill();

  const displayPlanes = getDisplayPlanes();
  const visiblePlanes = displayPlanes
    .map((plane) => {
      const point = planeToCanvasPoint(plane);

      return {
        plane,
        x: point ? point.x : null,
        y: point ? point.y : null
      };
    })
    .filter(({ plane, x, y }) => (
      hasNumber(x) &&
      hasNumber(y) &&
      plane.distance_nm <= radarRangeNm &&
      x >= padding &&
      x <= w - padding &&
      y >= padding &&
      y <= h - padding
    ))
    .sort((a, b) => a.plane.distance_nm - b.plane.distance_nm);
  const visiblePlaneIds = new Set(visiblePlanes.map(({ plane }) => getPlaneId(plane)));

  const outerPlanes = displayPlanes
    .filter((plane) => !visiblePlaneIds.has(getPlaneId(plane)))
    .sort((a, b) => a.distance_nm - b.distance_nm)
    .slice(0, OUTER_TRAFFIC_MAX);

  outerPlanes.forEach((plane) => {
    const bearingRad = plane.bearing_deg * Math.PI / 180;
    const sinBearing = Math.sin(bearingRad);
    const cosBearing = Math.cos(bearingRad);
    const xEdgeScale = sinBearing === 0 ? Infinity : halfViewportW / Math.abs(sinBearing);
    const yEdgeScale = cosBearing === 0 ? Infinity : halfViewportH / Math.abs(cosBearing);
    const edgeDistance = Math.max(1, Math.min(xEdgeScale, yEdgeScale) - OUTER_TRAFFIC_INSET * radarScale);
    const tickLength = 8 * radarScale;
    const innerDistance = edgeDistance - tickLength;
    const x1 = cx + sinBearing * innerDistance;
    const y1 = cy - cosBearing * innerDistance;
    const x2 = cx + sinBearing * edgeDistance;
    const y2 = cy - cosBearing * edgeDistance;
    const rangeSpread = Math.max(1, AIRCRAFT_DATA_RANGE_NM - radarRangeNm);
    const proximity = 1 - Math.min((plane.distance_nm - radarRangeNm) / rangeSpread, 1);
    const alpha = 0.16 + proximity * 0.24;

    ctx.strokeStyle = `rgba(67, 195, 255, ${alpha})`;
    ctx.lineWidth = 1 * radarScale;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  });

  const labelSlots = [];

  visiblePlanes.forEach(({ plane, x, y }) => {
    ctx.fillStyle = AIRCRAFT_CYAN;
    ctx.shadowColor = AIRCRAFT_CYAN;
    ctx.shadowBlur = 4 * radarScale;

    ctx.strokeStyle = AIRCRAFT_CYAN;
    ctx.lineWidth = 0.9 * radarScale;
    ctx.strokeRect(x - 3 * radarScale, y - 3 * radarScale, 6 * radarScale, 6 * radarScale);

    ctx.shadowBlur = 0;

    if (hasNumber(plane.track_deg) && hasNumber(plane.groundspeed_kt)) {
      const projectedDistanceNm = Math.min(
        plane.groundspeed_kt * (TRAJECTORY_MINUTES / 60),
        MAX_TRAJECTORY_NM
      );
      const planeLatLng = getPlaneLatLng(plane);

      if (!planeLatLng) {
        return;
      }

      const projectedPoint = latLngToCanvasPoint(
        destinationLatLng(planeLatLng.lat, planeLatLng.lon, projectedDistanceNm, plane.track_deg)
      );

      if (!projectedPoint) {
        return;
      }

      const projectedX = Math.min(Math.max(projectedPoint.x, padding), w - padding);
      const projectedY = Math.min(Math.max(projectedPoint.y, padding), h - padding);

      ctx.strokeStyle = AIRCRAFT_CYAN_DIM;
      ctx.lineWidth = 1 * radarScale;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(projectedX, projectedY);
      ctx.stroke();
    }

    const altitude = formatFlightLevel(plane);
    const speed = formatGroundspeed(plane);
    const callsign = plane.callsign || plane.icao24;
    const showSecondary = true;
    const labelX = x + 9 * radarScale;
    const labelY = y - 12 * radarScale;
    const labelWidth = Math.max(callsign.length * 7.2, showSecondary ? 78 : 0) * radarScale;
    const labelHeight = (showSecondary ? 26 : 14) * radarScale;
    const labelBox = {
      x: labelX,
      y: labelY - 12 * radarScale,
      w: labelWidth,
      h: labelHeight
    };
    const labelOverlaps = labelSlots.some((slot) => (
      labelBox.x < slot.x + slot.w &&
      labelBox.x + labelBox.w > slot.x &&
      labelBox.y < slot.y + slot.h &&
      labelBox.y + labelBox.h > slot.y
    ));

    if (labelOverlaps && radarRangeNm > 10) {
      return;
    }

    labelSlots.push(labelBox);

    ctx.fillStyle = AIRCRAFT_LABEL_BLUE;
    ctx.font = `500 ${13 * radarScale}px ${CANVAS_FONT}`;
    ctx.fillText(callsign, labelX, y - 12 * radarScale);

    if (showSecondary) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.62)";
      ctx.font = `500 ${9 * radarScale}px ${CANVAS_FONT}`;
      ctx.fillText(`${altitude} ${speed}`, labelX, y + 4 * radarScale);
    }
  });

  if (typeof drawAirportOverlay === "function") {
    const rangeSize = Math.min(rangeW, rangeH);

    drawAirportOverlay(ctx, {
      width: w,
      height: h,
      rangeW: rangeSize,
      rangeH: rangeSize,
      rangeSize,
      scale: radarScale,
      rangeNm: radarRangeNm,
      project(lat, lon) {
        return latLngToCanvasPoint({ lat, lon });
      }
    });
  }
}

function hasNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function formatFlightLevel(plane) {
  if (hasNumber(plane.altitude_ft)) {
    return `FL${String(Math.round(plane.altitude_ft / 100)).padStart(3, "0")}`;
  }

  return plane.on_ground ? "GND" : "FL---";
}

function formatGroundspeed(plane, separator = "") {
  return hasNumber(plane.groundspeed_kt)
    ? `${plane.groundspeed_kt}${separator}KT`
    : `---${separator}KT`;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function getPlaneId(plane) {
  return plane.icao24 || plane.callsign;
}

function polarToCartesianNm(distanceNm, bearingDeg) {
  const bearingRad = bearingDeg * Math.PI / 180;

  return {
    eastNm: Math.sin(bearingRad) * distanceNm,
    northNm: Math.cos(bearingRad) * distanceNm
  };
}

function cartesianToPolarNm(eastNm, northNm) {
  const distanceNm = Math.sqrt(eastNm * eastNm + northNm * northNm);
  const bearingDeg = (Math.atan2(eastNm, northNm) * 180 / Math.PI + 360) % 360;

  return {
    distance_nm: distanceNm,
    bearing_deg: bearingDeg
  };
}

function advancePlanePosition(plane, seconds) {
  if (!hasNumber(plane.distance_nm) || !hasNumber(plane.bearing_deg)) {
    return plane;
  }

  if (plane.on_ground || !hasNumber(plane.track_deg) || !hasNumber(plane.groundspeed_kt)) {
    return plane;
  }

  const elapsedSeconds = clamp(seconds, 0, MAX_EXTRAPOLATION_SECONDS);
  const distanceTraveledNm = plane.groundspeed_kt * elapsedSeconds / 3600;
  const position = polarToCartesianNm(plane.distance_nm, plane.bearing_deg);
  const trackRad = plane.track_deg * Math.PI / 180;
  const baseLatLng = getPlaneLatLng(plane);
  const advancedLatLng = baseLatLng
    ? destinationLatLng(baseLatLng.lat, baseLatLng.lon, distanceTraveledNm, plane.track_deg)
    : null;

  return {
    ...plane,
    ...(advancedLatLng || {}),
    ...cartesianToPolarNm(
      position.eastNm + Math.sin(trackRad) * distanceTraveledNm,
      position.northNm + Math.cos(trackRad) * distanceTraveledNm
    )
  };
}

function mixPlanePosition(fromPlane, toPlane, progress) {
  const from = polarToCartesianNm(fromPlane.distance_nm, fromPlane.bearing_deg);
  const to = polarToCartesianNm(toPlane.distance_nm, toPlane.bearing_deg);
  const easedProgress = 1 - Math.pow(1 - progress, 3);
  const fromLatLng = getPlaneLatLng(fromPlane);
  const toLatLng = getPlaneLatLng(toPlane);
  const mixedLatLng = fromLatLng && toLatLng
    ? {
        lat: fromLatLng.lat + (toLatLng.lat - fromLatLng.lat) * easedProgress,
        lon: fromLatLng.lon + (toLatLng.lon - fromLatLng.lon) * easedProgress
      }
    : null;

  return {
    ...toPlane,
    ...(mixedLatLng || {}),
    ...cartesianToPolarNm(
      from.eastNm + (to.eastNm - from.eastNm) * easedProgress,
      from.northNm + (to.northNm - from.northNm) * easedProgress
    )
  };
}

function getDisplayPlane(plane, now = Date.now()) {
  const reportTime = plane._reportTime || now;
  const sourceAgeSeconds = hasNumber(plane.seen_seconds) ? plane.seen_seconds : 0;
  const elapsedSeconds = sourceAgeSeconds + (now - reportTime) / 1000;
  const projectedPlane = advancePlanePosition(plane, elapsedSeconds);

  if (!plane._smoothFrom || !plane._smoothStart) {
    return projectedPlane;
  }

  const progress = clamp((now - plane._smoothStart) / AIRCRAFT_SMOOTH_MS, 0, 1);

  return progress >= 1
    ? projectedPlane
    : mixPlanePosition(plane._smoothFrom, projectedPlane, progress);
}

function getDisplayPlanes(now = Date.now()) {
  return planes
    .filter(shouldShowPlane)
    .map((plane) => getDisplayPlane(plane, now));
}

function shouldShowPlane(plane) {
  if (aoaFilterEnabled && !isAoaPlane(plane)) {
    return false;
  }

  return !ops121Hidden || !isOps121Plane(plane);
}

function isAoaPlane(plane) {
  const registration = typeof plane.registration === "string"
    ? plane.registration.trim().toUpperCase()
    : "";

  return AOA_TAIL_NUMBERS.has(registration);
}

function isOps121Plane(plane) {
  const callsign = typeof plane.callsign === "string"
    ? plane.callsign.trim().toUpperCase()
    : "";

  return OPS_121_CALLSIGN_PREFIXES.some((prefix) => callsign.startsWith(prefix));
}

function updateRangeControls() {
  document.querySelectorAll("[data-range]").forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.range) === radarRangeNm);
  });
}

function updateAoaControl() {
  if (aoaToggle) {
    aoaToggle.classList.toggle("active", aoaFilterEnabled);
  }
}

function updateAoaGroundPanel() {
  if (!aoaGroundPanel || !aoaGroundCount || !aoaGroundList) {
    return;
  }

  const aoaPlanesByRegistration = new Map(
    planes
      .filter(isAoaPlane)
      .map((plane) => [plane.registration.trim().toUpperCase(), plane])
  );
  const groundedFleet = AOA_FLEET
    .map((registration) => ({
      registration,
      plane: aoaPlanesByRegistration.get(registration)
    }))
    .filter(({ plane }) => !plane || plane.on_ground);

  aoaGroundPanel.hidden = !aoaFilterEnabled || groundedFleet.length === 0;
  aoaGroundCount.textContent = `${groundedFleet.length} GROUND`;
  aoaGroundList.innerHTML = groundedFleet
    .map(({ registration, plane }) => {
      const airportOrRange = plane && hasNumber(plane.distance_nm)
        ? `${plane.distance_nm} NM / ${plane.bearing_deg}°`
        : "ON GROUND";

      return `
        <div class="aoa-ground-item">
          <strong>${registration}</strong>
          <span>${airportOrRange}</span>
        </div>
      `;
    })
    .join("");
}

function updateOps121Control() {
  if (ops121Toggle) {
    ops121Toggle.classList.toggle("active", ops121Hidden);
  }
}

function toggleAoaFilter() {
  aoaFilterEnabled = !aoaFilterEnabled;
  updateAoaControl();
  updateAircraftCount();
  updateAoaGroundPanel();
  drawRadar();
}

function toggleOps121Filter() {
  ops121Hidden = !ops121Hidden;
  updateOps121Control();
  updateAircraftCount();
  drawRadar();
}

function toggleUi() {
  document.body.classList.toggle("ui-hidden");
}

function revealUi() {
  if (document.body.classList.contains("ui-hidden")) {
    document.body.classList.remove("ui-hidden");
  }
}

function setRadarRange(rangeNm) {
  radarRangeNm = rangeNm;
  updateRangeControls();
  updateAircraftCount();
  updateLeafletMap();
  drawRadar();
}

function updateAircraftCount() {
  if (aircraftCount) {
    aircraftCount.textContent = getDisplayPlanes().filter((plane) => plane.distance_nm <= radarRangeNm).length;
  }
}

async function fetchAircraft() {
  try {
    const fetchStartedAt = Date.now();
    const res = await fetch(`/api/aircraft?t=${fetchStartedAt}`, {
      cache: "no-store"
    });
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.details || `Aircraft API error: ${res.status}`);
    }

    const now = Date.now();
    const previousDisplayPlanes = new Map(
      getDisplayPlanes(now).map((plane) => [getPlaneId(plane), plane])
    );

    planes = (data.aircraft || []).map((plane) => {
      const previousPlane = previousDisplayPlanes.get(getPlaneId(plane));

      return {
        ...plane,
        _reportTime: now,
        _smoothStart: previousPlane ? now : null,
        _smoothFrom: previousPlane
          ? {
              distance_nm: previousPlane.distance_nm,
              bearing_deg: previousPlane.bearing_deg
            }
          : null
      };
    });

    updateAircraftCount();
    updateAoaGroundPanel();
    if (dataStatus) {
      const cacheStatus = data.cached ? "CACHED" : data.status || (planes.length ? "LIVE" : "NO AIRCRAFT");
      dataStatus.textContent = data.warning || cacheStatus;
    }
    if (targets) {
      targets.innerHTML = planes
        .filter(shouldShowPlane)
        .slice(0, 12)
        .map((plane) => {
          const altitude = hasNumber(plane.altitude_ft)
            ? `${plane.altitude_ft.toLocaleString()} FT`
            : plane.on_ground ? "GND" : "ALT N/A";

          const speed = hasNumber(plane.groundspeed_kt)
            ? `${plane.groundspeed_kt} KT`
            : "SPD N/A";

          return `
            <div class="target">
              <strong>${plane.callsign || plane.icao24}</strong>
              <span>${plane.distance_nm} NM / ${plane.bearing_deg}°</span>
              <span>${altitude} / ${speed}</span>
            </div>
          `;
        })
        .join("");
    }

    drawRadar();
  } catch (err) {
    console.error("Failed to fetch aircraft", err);
    if (aircraftCount) {
      aircraftCount.textContent = "--";
    }
    if (dataStatus) {
      dataStatus.textContent = err.message;
    }
    updateAoaGroundPanel();
  }
}

async function refreshAircraftLoop() {
  const refreshStartedAt = Date.now();

  window.clearTimeout(aircraftRefreshTimer);
  await fetchAircraft();

  const elapsedMs = Date.now() - refreshStartedAt;
  const nextRefreshDelay = Math.max(1000, AIRCRAFT_REFRESH_MS - elapsedMs);

  aircraftRefreshTimer = window.setTimeout(
    refreshAircraftLoop,
    nextRefreshDelay
  );
}

requestAnimationFrame(resizeRadar);
updateRangeControls();
updateAoaControl();
updateOps121Control();
updateAoaGroundPanel();
document.querySelectorAll("[data-range]").forEach((button) => {
  button.addEventListener("click", () => setRadarRange(Number(button.dataset.range)));
});
if (aoaToggle) {
  aoaToggle.addEventListener("click", toggleAoaFilter);
}
if (ops121Toggle) {
  ops121Toggle.addEventListener("click", toggleOps121Filter);
}
fullscreenToggle.addEventListener("click", toggleFullscreen);
uiToggle.addEventListener("click", toggleUi);
document.addEventListener("click", (event) => {
  if (event.target === uiToggle) return;
  revealUi();
});
document.addEventListener("touchstart", (event) => {
  if (event.target === uiToggle) return;
  revealUi();
}, { passive: true });
document.addEventListener("fullscreenchange", () => {
  updateFullscreenButton();
  showFullscreenControls();
  resizeRadar();
});
["mousemove", "mousedown", "keydown", "touchstart"].forEach((eventName) => {
  document.addEventListener(eventName, showFullscreenControls, { passive: true });
});
updateFullscreenButton();
showFullscreenControls();
refreshAircraftLoop();
updateClock();
setInterval(drawRadar, 250);
setInterval(updateClock, 1000);
window.addEventListener("resize", resizeRadar);
