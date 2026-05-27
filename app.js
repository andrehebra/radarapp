const canvas = document.getElementById("radar");
const ctx = canvas.getContext("2d");

const aircraftCount = document.getElementById("aircraft-count");
const dataStatus = document.getElementById("data-status");
const lastUpdated = document.getElementById("last-updated");
const fullscreenLocalTime = document.getElementById("fullscreen-local-time");
const fullscreenUtcTime = document.getElementById("fullscreen-utc-time");
const rangeLabel = document.getElementById("range-label");
const fullscreenToggle = document.getElementById("fullscreen-toggle");
const targets = document.getElementById("targets");

const AIRCRAFT_REFRESH_MS = 600000;
const TRAJECTORY_MINUTES = 0.75;
const MAX_TRAJECTORY_NM = 3;
const EDGE_PADDING = 42;
const CANVAS_FONT = "Inter, SF Pro Display, SF Pro Text, Segoe UI, Roboto, Helvetica, Arial, sans-serif";

let planes = [];
let radarRangeNm = 50;
let radarWidth = 1600;
let radarHeight = 900;
let radarScale = 1;

function resizeRadar() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const nextWidth = Math.max(1, Math.round(rect.width || window.innerWidth));
  const nextHeight = Math.max(1, Math.round(rect.height || window.innerHeight));
  const pixelWidth = Math.round(nextWidth * dpr);
  const pixelHeight = Math.round(nextHeight * dpr);

  radarWidth = nextWidth;
  radarHeight = nextHeight;
  radarScale = Math.min(Math.max(Math.min(radarWidth, radarHeight) / 900, 1), 1.5);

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

  lastUpdated.textContent = `UTC ${utcTime} / LOCAL ${localTime}`;
  fullscreenLocalTime.textContent = localTime;
  fullscreenUtcTime.textContent = `UTC ${utcTime}`;
}

function updateFullscreenButton() {
  fullscreenToggle.textContent = document.fullscreenElement ? "EXIT" : "FULL";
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

  ctx.fillStyle = "#9cffb3";
  ctx.beginPath();
  ctx.arc(cx, cy, 5 * radarScale, 0, Math.PI * 2);
  ctx.fill();

  const visiblePlanes = planes.filter((plane) => plane.distance_nm <= radarRangeNm);

  visiblePlanes.forEach((plane) => {
    const bearingRad = plane.bearing_deg * Math.PI / 180;
    const scaledDistance = Math.min(plane.distance_nm / radarRangeNm, 1);

    const rawX = cx + Math.sin(bearingRad) * scaledDistance * halfRangeW;
    const rawY = cy - Math.cos(bearingRad) * scaledDistance * halfRangeH;
    const x = Math.min(Math.max(rawX, padding), w - padding);
    const y = Math.min(Math.max(rawY, padding), h - padding);

    ctx.fillStyle = "#9cffb3";
    ctx.shadowColor = "#9cffb3";
    ctx.shadowBlur = 12 * radarScale;

    ctx.strokeStyle = "#9cffb3";
    ctx.lineWidth = 1 * radarScale;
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

      ctx.strokeStyle = "rgba(156, 255, 179, 0.45)";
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

    ctx.fillStyle = "rgba(156, 255, 179, 0.9)";
    ctx.font = `500 ${13 * radarScale}px ${CANVAS_FONT}`;
    ctx.fillText(plane.callsign || plane.icao24, x + 9 * radarScale, y - 12 * radarScale);
    ctx.font = `500 ${10 * radarScale}px ${CANVAS_FONT}`;
    ctx.fillText(`${altitude} ${speed}`, x + 9 * radarScale, y + 4 * radarScale);
  });
}

function updateRangeControls() {
  rangeLabel.textContent = `RANGE: ${radarRangeNm} NM`;

  document.querySelectorAll("[data-range]").forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.range) === radarRangeNm);
  });
}

function setRadarRange(rangeNm) {
  radarRangeNm = rangeNm;
  updateRangeControls();
  updateAircraftCount();
  drawRadar();
}

function updateAircraftCount() {
  aircraftCount.textContent = planes.filter((plane) => plane.distance_nm <= radarRangeNm).length;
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
    dataStatus.textContent = data.warning || data.status || (planes.length ? "LIVE" : "NO AIRCRAFT");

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
    aircraftCount.textContent = "--";
    dataStatus.textContent = err.message;
  }
}

requestAnimationFrame(resizeRadar);
updateRangeControls();
document.querySelectorAll("[data-range]").forEach((button) => {
  button.addEventListener("click", () => setRadarRange(Number(button.dataset.range)));
});
fullscreenToggle.addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", () => {
  updateFullscreenButton();
  resizeRadar();
});
updateFullscreenButton();
fetchAircraft();
updateClock();
setInterval(fetchAircraft, AIRCRAFT_REFRESH_MS);
setInterval(drawRadar, 250);
setInterval(updateClock, 1000);
window.addEventListener("resize", resizeRadar);
