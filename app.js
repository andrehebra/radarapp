const canvas = document.getElementById("radar");
const ctx = canvas.getContext("2d");

const aircraftCount = document.getElementById("aircraft-count");
const dataStatus = document.getElementById("data-status");
const lastUpdated = document.getElementById("last-updated");
const fullscreenLocalTime = document.getElementById("fullscreen-local-time");
const fullscreenUtcTime = document.getElementById("fullscreen-utc-time");
const uiToggle = document.getElementById("ui-toggle");
const fullscreenToggle = document.getElementById("fullscreen-toggle");
const targets = document.getElementById("targets");

const AIRCRAFT_REFRESH_MS = 300000;
const AIRCRAFT_DATA_RANGE_NM = 100;
const TRAJECTORY_MINUTES = 0.75;
const MAX_TRAJECTORY_NM = 3;
const OUTER_TRAFFIC_MAX = 48;
const OUTER_TRAFFIC_INSET = 14;
const EDGE_PADDING = 42;
const RADAR_DRAW_SCALE = 1;
const CANVAS_FONT = "Inter, SF Pro Display, SF Pro Text, Segoe UI, Roboto, Helvetica, Arial, sans-serif";
const RADAR_MINT = "#ffffffff";
const RADAR_MINT_SOFT = "rgba(255, 255, 255, 1)";
const RADAR_MINT_DIM = "rgba(255, 255, 255, 1)";
const AIRCRAFT_CYAN = "#43c3ff";
const AIRCRAFT_CYAN_DIM = "rgba(67, 195, 255, 0.46)";
const AIRCRAFT_LABEL_BLUE = "rgba(67, 195, 255, 0.92)";

let planes = [];
let radarRangeNm = 50;
let radarWidth = 1600;
let radarHeight = 900;
let radarScale = RADAR_DRAW_SCALE;
let controlsHideTimer = null;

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

  drawRadar();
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
  const w = radarWidth;
  const h = radarHeight;
  const cx = w / 2;
  const cy = h / 2;
  const padding = EDGE_PADDING * radarScale;
  const rangeW = Math.max(1, w - padding * 2);
  const rangeH = Math.max(1, h - padding * 2);
  const halfRangeW = rangeW / 2;
  const halfRangeH = rangeH / 2;

  ctx.clearRect(0, 0, w, h);

  if (typeof drawAirportOverlay === "function") {
    drawAirportOverlay(ctx, {
      width: w,
      height: h,
      rangeW,
      rangeH,
      scale: radarScale,
      rangeNm: radarRangeNm
    });
  }

  ctx.fillStyle = RADAR_MINT;
  ctx.beginPath();
  ctx.arc(cx, cy, 5 * radarScale, 0, Math.PI * 2);
  ctx.fill();

  const visiblePlanes = planes
    .filter((plane) => plane.distance_nm <= radarRangeNm)
    .map((plane) => {
      const bearingRad = plane.bearing_deg * Math.PI / 180;
      const scaledDistance = Math.min(plane.distance_nm / radarRangeNm, 1);
      const rawX = cx + Math.sin(bearingRad) * scaledDistance * halfRangeW;
      const rawY = cy - Math.cos(bearingRad) * scaledDistance * halfRangeH;

      return {
        plane,
        x: Math.min(Math.max(rawX, padding), w - padding),
        y: Math.min(Math.max(rawY, padding), h - padding)
      };
    })
    .sort((a, b) => a.plane.distance_nm - b.plane.distance_nm);

  const outerPlanes = planes
    .filter((plane) => plane.distance_nm > radarRangeNm)
    .sort((a, b) => a.distance_nm - b.distance_nm)
    .slice(0, OUTER_TRAFFIC_MAX);

  outerPlanes.forEach((plane) => {
    const bearingRad = plane.bearing_deg * Math.PI / 180;
    const sinBearing = Math.sin(bearingRad);
    const cosBearing = Math.cos(bearingRad);
    const xEdgeScale = sinBearing === 0 ? Infinity : halfRangeW / Math.abs(sinBearing);
    const yEdgeScale = cosBearing === 0 ? Infinity : halfRangeH / Math.abs(cosBearing);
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
    const bearingRad = plane.bearing_deg * Math.PI / 180;

    ctx.fillStyle = AIRCRAFT_CYAN;
    ctx.shadowColor = AIRCRAFT_CYAN;
    ctx.shadowBlur = 4 * radarScale;

    ctx.strokeStyle = AIRCRAFT_CYAN;
    ctx.lineWidth = 0.9 * radarScale;
    ctx.strokeRect(x - 3 * radarScale, y - 3 * radarScale, 6 * radarScale, 6 * radarScale);

    ctx.shadowBlur = 0;

    if (plane.track_deg !== null && plane.track_deg !== undefined && plane.groundspeed_kt) {
      const trackRad = plane.track_deg * Math.PI / 180;
      const projectedDistanceNm = Math.min(
        plane.groundspeed_kt * (TRAJECTORY_MINUTES / 60),
        MAX_TRAJECTORY_NM
      );
      const projectedScale = projectedDistanceNm / radarRangeNm;
      const rawProjectedX = x + Math.sin(trackRad) * projectedScale * halfRangeW;
      const rawProjectedY = y - Math.cos(trackRad) * projectedScale * halfRangeH;
      const projectedX = Math.min(Math.max(rawProjectedX, padding), w - padding);
      const projectedY = Math.min(Math.max(rawProjectedY, padding), h - padding);

      ctx.strokeStyle = AIRCRAFT_CYAN_DIM;
      ctx.lineWidth = 1 * radarScale;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(projectedX, projectedY);
      ctx.stroke();
    }

    const altitude = plane.altitude_ft
      ? `FL${String(Math.round(plane.altitude_ft / 100)).padStart(3, "0")}`
      : plane.on_ground ? "GND" : "FL---";
    const speed = plane.groundspeed_kt
      ? `${plane.groundspeed_kt}KT`
      : "---KT";
    const callsign = plane.callsign || plane.icao24;
    const crowdCount = visiblePlanes.filter((target) => {
      const dx = target.x - x;
      const dy = target.y - y;

      return Math.sqrt(dx * dx + dy * dy) < 54 * radarScale;
    }).length;
    const showSecondary = radarRangeNm <= 25 && crowdCount <= 2;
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
}

function updateRangeControls() {
  document.querySelectorAll("[data-range]").forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.range) === radarRangeNm);
  });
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
  drawRadar();
}

function updateAircraftCount() {
  if (aircraftCount) {
    aircraftCount.textContent = planes.filter((plane) => plane.distance_nm <= radarRangeNm).length;
  }
}

async function fetchAircraft() {
  try {
    const res = await fetch("/api/aircraft");
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.details || `Aircraft API error: ${res.status}`);
    }

    planes = data.aircraft || [];

    updateAircraftCount();
    if (dataStatus) {
      dataStatus.textContent = data.warning || data.status || (planes.length ? "LIVE" : "NO AIRCRAFT");
    }

    if (targets) {
      targets.innerHTML = planes
        .slice(0, 12)
        .map((plane) => {
          const altitude = plane.altitude_ft
            ? `${plane.altitude_ft.toLocaleString()} FT`
            : "ALT N/A";

          const speed = plane.groundspeed_kt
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
  }
}

requestAnimationFrame(resizeRadar);
updateRangeControls();
document.querySelectorAll("[data-range]").forEach((button) => {
  button.addEventListener("click", () => setRadarRange(Number(button.dataset.range)));
});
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
fetchAircraft();
updateClock();
setInterval(fetchAircraft, AIRCRAFT_REFRESH_MS);
setInterval(drawRadar, 250);
setInterval(updateClock, 1000);
window.addEventListener("resize", resizeRadar);
