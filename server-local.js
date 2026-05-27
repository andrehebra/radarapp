const express = require("express");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 3000;

const HOME_LAT = 28.5455;
const HOME_LON = -81.3329;
const RANGE_NM = 50;
const AIRCRAFT_CACHE_MS = 600000;

let aircraftCache = null;
let aircraftCacheTime = 0;
let aircraftFetchPromise = null;

app.use(cors());
app.use(express.static("."));

async function fetchAircraftFromAirplanesLive() {
  const url = `https://api.airplanes.live/v2/point/${HOME_LAT}/${HOME_LON}/${RANGE_NM}`;
  const response = await fetch(url);

  if (!response.ok) {
    const retryAfter = response.headers.get("retry-after");
    const retryMessage = retryAfter ? `; retry after ${retryAfter}s` : "";

    throw new Error(`Airplanes.live error: ${response.status}${retryMessage}`);
  }

  const data = await response.json();

  const aircraft = (data.ac || [])
    .map((aircraftState) => {
      if (!aircraftState.lat || !aircraftState.lon) return null;

      const onGround = aircraftState.alt_baro === "ground";
      const altitude =
        typeof aircraftState.alt_baro === "number"
          ? aircraftState.alt_baro
          : null;

      return {
        icao24: aircraftState.hex,
        callsign: (aircraftState.flight || aircraftState.r || aircraftState.hex || "UNKNOWN").trim(),
        registration: aircraftState.r || null,
        aircraft_type: aircraftState.t || null,
        description: aircraftState.desc || null,
        lat: aircraftState.lat,
        lon: aircraftState.lon,
        altitude_ft: altitude,
        groundspeed_kt:
          typeof aircraftState.gs === "number" ? Math.round(aircraftState.gs) : null,
        track_deg:
          typeof aircraftState.track === "number"
            ? aircraftState.track
            : aircraftState.true_heading,
        vertical_rate_fpm:
          typeof aircraftState.baro_rate === "number"
            ? aircraftState.baro_rate
            : aircraftState.geom_rate || null,
        on_ground: onGround,
        distance_nm: Number(aircraftState.dst.toFixed(1)),
        bearing_deg: Number(aircraftState.dir.toFixed(0)),
        seen_seconds: aircraftState.seen
      };
    })
    .filter(Boolean)
    .filter((plane) => plane.distance_nm <= RANGE_NM)
    .sort((a, b) => a.distance_nm - b.distance_nm);

  return {
    home: {
      lat: HOME_LAT,
      lon: HOME_LON
    },
    aircraft,
    source: "Airplanes.live"
  };
}

app.get("/api/aircraft", async (req, res) => {
  try {
    const now = Date.now();

    if (aircraftCache && now - aircraftCacheTime < AIRCRAFT_CACHE_MS) {
      res.json({
        ...aircraftCache,
        cached: true
      });
      return;
    }

    if (aircraftFetchPromise) {
      const aircraftData = await aircraftFetchPromise;
      res.json({
        ...aircraftData,
        cached: true
      });
      return;
    }

    aircraftFetchPromise = fetchAircraftFromAirplanesLive();
    const aircraftData = await aircraftFetchPromise;
    aircraftFetchPromise = null;

    aircraftCache = aircraftData;
    aircraftCacheTime = now;

    res.json({
      ...aircraftCache,
      cached: false,
      status: "LIVE"
    });
  } catch (error) {
    aircraftFetchPromise = null;
    console.error(error);

    if (aircraftCache) {
      res.json({
        ...aircraftCache,
        cached: true,
        status: "STALE",
        warning: error.message
      });
      return;
    }

    res.status(error.message.includes("429") ? 429 : 500).json({
      error: "Failed to fetch aircraft data",
      details: error.message,
      status: error.message.includes("429") ? "RATE LIMITED" : "DATA ERROR"
    });
  }
});

app.listen(PORT, () => {
  console.log(`SkyScope running at http://localhost:${PORT}`);
});
