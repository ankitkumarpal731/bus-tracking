// server.js — Day-9 (JWT auth + role-based)
// Save / overwrite C:\Users\pc\bus-tracking\server.js

require("dotenv").config();
const express = require("express");
const http = require("http");
const mongoose = require("mongoose");
const cors = require("cors");
const path = require("path");
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const { Parser } = require("json2csv");

const app = express();
app.use(express.json());
app.use(cors());

// CONFIG
const PORT = process.env.PORT || 5001;
const MONGO_URI = process.env.MONGO_URI || "mongodb+srv://ankitkumarpal731_db_user:Ankit731@cluster0.evdpt8j.mongodb.net/bustracking?retryWrites=true&w=majority";
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASS = process.env.ADMIN_PASS || "secret123";
const DRIVER_API_KEY = process.env.DRIVER_API_KEY || "driver123";
const JWT_SECRET = process.env.JWT_SECRET || "dev_secret_change_me";
const JWT_EXP = process.env.JWT_EXP || "8h";

if (!MONGO_URI) {
  console.warn("⚠️  MONGO_URI not set — connect will fail unless provided in environment");
}

// MODELS (ensure these files exist: models/Location.js, models/Route.js, models/StopEvent.js)
const Location = require("./models/Location");
const Route = require("./models/Route");
const StopEvent = require("./models/StopEvent");

// Connect Mongo
mongoose
  .connect(MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => console.log("✅ MongoDB connected"))
  .catch(err => console.error("❌ MongoDB error:", err));

// HTTP + Socket
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

// static web
app.use("/web", express.static(path.join(__dirname, "web")));
app.get("/health", (req, res) => res.json({ status: "ok" }));

/* ---------------------------
   Auth helpers: JWT create & middleware
   ---------------------------*/
function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXP });
}

function verifyTokenFromHeader(req) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) return null;
  const token = auth.split(" ")[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return decoded;
  } catch (e) {
    return null;
  }
}

// role middleware factory
function requireJwtRole(role) {
  return (req, res, next) => {
    const decoded = verifyTokenFromHeader(req);
    if (!decoded) return res.status(401).json({ error: "Invalid or missing token" });
    if (role && decoded.role !== role) return res.status(403).json({ error: "Forbidden (role mismatch)" });
    req.user = decoded;
    next();
  };
}

/* ---------------------------
   Simple auth route(s)
   ---------------------------*/
app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: "username+password required" });

    // For now use .env admin credential (simple). In prod, use a User DB and hashed passwords.
    if (username === ADMIN_USER && password === ADMIN_PASS) {
      const token = signToken({ sub: ADMIN_USER, role: "admin", username: ADMIN_USER });
      return res.json({ token, role: "admin", expiresIn: JWT_EXP });
    }

    // else reject - you may add DB users here
    return res.status(401).json({ error: "Invalid credentials" });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// Demo passenger token (for testing passenger UI)
app.post("/api/auth/passenger", (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: "userId required" });
  const token = signToken({ sub: userId, role: "passenger", userId });
  return res.json({ token, role: "passenger", expiresIn: JWT_EXP });
});

/* ---------------------------
   Utility functions
   ---------------------------*/
const toRad = d => d * Math.PI / 180;
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* Polyline projection helper */
function projectPointOnPolyline(lat, lon, polyline) {
  if (!Array.isArray(polyline) || polyline.length < 2) return null;
  let totalDist = 0, min = Infinity, nearest = null;
  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i], b = polyline[i + 1];
    // distance of segment (km)
    const seg = haversineKm(a.latitude, a.longitude, b.latitude, b.longitude);
    // simple linear projection in lat/lon space (approx)
    const Ax = a.latitude, Ay = a.longitude, Bx = b.latitude, By = b.longitude, Px = lat, Py = lon;
    const ABx = Bx - Ax, ABy = By - Ay, APx = Px - Ax, APy = Py - Ay;
    const ab2 = ABx * ABx + ABy * ABy;
    let t = ab2 > 0 ? (APx * ABx + APy * ABy) / ab2 : 0;
    t = Math.max(0, Math.min(1, t));
    const projLat = Ax + t * ABx, projLon = Ay + t * ABy;
    const d = haversineKm(lat, lon, projLat, projLon);
    if (d < min) {
      min = d;
      nearest = { segmentIndex: i, t, point: { latitude: projLat, longitude: projLon }, distAlongKm: totalDist + seg * t };
    }
    totalDist += seg;
  }
  return { nearest, totalDistKm: totalDist, distToLineKm: min };
}

/* ---------------------------
   APIs
   ---------------------------*/

// Routes CRUD (admin)
app.post("/api/route", requireJwtRole("admin"), async (req, res) => {
  try {
    const { routeId, name, stops, polyline } = req.body;
    if (!routeId || !Array.isArray(stops)) return res.status(400).json({ error: "Missing routeId or stops (array)" });
    const normalized = stops.map((s, idx) => ({
      name: s.name || `Stop ${idx + 1}`,
      latitude: Number(s.latitude),
      longitude: Number(s.longitude),
      order: typeof s.order === "number" ? s.order : idx
    }));
    const doc = await Route.findOneAndUpdate(
      { routeId },
      { routeId, name: name || routeId, stops: normalized, polyline: polyline || [] },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    res.json({ success: true, route: doc });
  } catch (err) {
    console.error("POST /api/route error:", err);
    res.status(500).json({ error: err.message });
  }
});
app.get("/api/routes", requireJwtRole("admin"), async (req, res) => {
  res.json(await Route.find({}).lean());
});

// Location update (driver key required)
app.post("/api/location/update", async (req, res) => {
  try {
    if (DRIVER_API_KEY) {
      const key = req.header("x-api-key");
      if (!key || key !== DRIVER_API_KEY) return res.status(401).json({ error: "Unauthorized driver" });
    }

    const { busId, latitude, longitude, speed, routeId, occupancy, capacity, status } = req.body;
    if (!busId || typeof latitude !== "number" || typeof longitude !== "number") return res.status(400).json({ error: "Missing busId/latitude/longitude" });

    const prev = await Location.findOne({ busId }).lean().exec();
    const deltaKm = prev ? haversineKm(prev.latitude, prev.longitude, latitude, longitude) : 0;

    const update = { latitude, longitude, updatedAt: new Date() };
    if (typeof speed === "number") update.speed = speed;
    if (typeof occupancy === "number") update.occupancy = occupancy;
    if (typeof capacity === "number") update.capacity = capacity;
    if (routeId) update.routeId = routeId;

    // determine status (use only allowed statuses)
    const derivedStatus = (status && ["running", "stopped", "idle"].includes(status)) ? status : ((typeof speed === "number" && speed < 1) ? "stopped" : "running");
    update.status = derivedStatus;

    update.totalDistanceKm = Number(((prev?.totalDistanceKm || 0) + deltaKm).toFixed(4));

    const location = await Location.findOneAndUpdate(
      { busId },
      { $set: update },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );

    // Broadcast to sockets
    io.emit("location", location);
    io.to(busId).emit("location", location);
    io.emit("occupancy", { busId, occupancy: location.occupancy, capacity: location.capacity });

    return res.json({ success: true, location });
  } catch (err) {
    console.error("POST /api/location/update error:", err);
    return res.status(500).json({ error: err.message });
  }
});

// ETA endpoint (public read; passengers can call without auth)
app.get("/api/eta/:busId", async (req, res) => {
  try {
    const busId = req.params.busId;
    const loc = await Location.findOne({ busId }).lean().exec();
    if (!loc) return res.status(404).json({ error: "Bus not found" });
    if (!loc.routeId) return res.status(400).json({ error: "Bus has no routeId" });

    const routeDoc = await Route.findOne({ routeId: loc.routeId }).lean().exec();
    if (!routeDoc || !Array.isArray(routeDoc.polyline) || !routeDoc.polyline.length) return res.status(400).json({ error: "Route polyline missing" });

    const proj = projectPointOnPolyline(loc.latitude, loc.longitude, routeDoc.polyline);
    if (!proj || !proj.nearest) return res.status(400).json({ error: "Projection failed" });

    const distAlongKm = proj.nearest.distAlongKm;
    const totalDistKm = proj.totalDistKm;
    const remainingKm = Math.max(0, totalDistKm - distAlongKm);
    const progressPct = totalDistKm > 0 ? ((distAlongKm / totalDistKm) * 100) : 0;
    const avgSpeed = (typeof loc.avgSpeed === "number" && loc.avgSpeed > 0) ? loc.avgSpeed : ((typeof loc.speed === "number" && loc.speed > 0) ? loc.speed : 20);
    const etaMinutes = (avgSpeed > 0) ? Math.round((remainingKm / avgSpeed) * 60) : null;
    return res.json({
      busId,
      routeId: loc.routeId,
      progress_pct: Number(progressPct.toFixed(1)),
      distance_remaining_km: Number(remainingKm.toFixed(3)),
      eta_minutes: etaMinutes,
      nextStopIndex: loc.currentStopIndex ?? null,
      projectedPoint: proj.nearest.point,
      currentSpeed: loc.speed ?? null,
      avgSpeed: Number(avgSpeed)
    });
  } catch (err) {
    console.error("GET /api/eta/:busId error", err);
    res.status(500).json({ error: err.message });
  }
});

/* Analytics & Admin Controls — protected by admin JWT */
app.get("/api/analytics/dwell/:routeId", requireJwtRole("admin"), async (req, res) => {
  try {
    const routeId = req.params.routeId;
    const pipeline = [
      { $match: { routeId, event: "departure", dwellSeconds: { $ne: null } } },
      { $group: { _id: "$stopIndex", avgDwellSec: { $avg: "$dwellSeconds" }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ];
    const result = await mongoose.connection.collection("stopevents").aggregate(pipeline).toArray();
    const routeDoc = await Route.findOne({ routeId }).lean().exec();
    const stops = routeDoc?.stops || [];
    const out = result.map(r => ({ stopIndex: r._id, stopName: stops[r._id]?.name || `Stop ${r._id}`, avgDwellSec: Math.round(r.avgDwellSec), samples: r.count }));
    res.json(out);
  } catch (err) {
    console.error("Analytics dwell error:", err);
    res.status(500).json({ error: err.message });
  }
});
app.get("/api/analytics/busiest-stops/:routeId", requireJwtRole("admin"), async (req, res) => {
  try {
    const routeId = req.params.routeId;
    const pipeline = [
      { $match: { routeId, event: "arrival" } },
      { $group: { _id: "$stopIndex", arrivals: { $sum: 1 } } },
      { $sort: { arrivals: -1 } }
    ];
    const result = await mongoose.connection.collection("stopevents").aggregate(pipeline).toArray();
    const routeDoc = await Route.findOne({ routeId }).lean().exec();
    const stops = routeDoc?.stops || [];
    const out = result.map(r => ({ stopIndex: r._id, stopName: stops[r._id]?.name || `Stop ${r._id}`, arrivals: r.arrivals }));
    res.json(out);
  } catch (err) {
    console.error("Analytics busiest error:", err);
    res.status(500).json({ error: err.message });
  }
});
app.get("/api/analytics/route-summary/:routeId", requireJwtRole("admin"), async (req, res) => {
  try {
    const routeId = req.params.routeId;
    const buses = await Location.find({ routeId }).lean().exec();
    if (!buses.length) return res.json({ routeId, message: "No active buses" });
    const avgSpeed = (buses.reduce((a, b) => a + (b.avgSpeed || 0), 0) / buses.length).toFixed(1);
    const avgOccupancy = (buses.reduce((a, b) => a + (b.occupancy || 0), 0) / buses.length).toFixed(1);
    res.json({ routeId, activeBuses: buses.length, avgSpeedKmh: Number(avgSpeed), avgOccupancy: Number(avgOccupancy) });
  } catch (err) {
    console.error("Analytics summary error:", err);
    res.status(500).json({ error: err.message });
  }
});

/* Admin control: disable/enable bus */
app.post("/api/admin/bus/control", requireJwtRole("admin"), async (req, res) => {
  try {
    const { busId, action } = req.body;
    if (!busId || !["disable", "enable"].includes(action)) return res.status(400).json({ error: "busId + action=disable|enable required" });
    const loc = await Location.findOne({ busId });
    if (!loc) return res.status(404).json({ error: "Bus not found" });

    // ensure we use allowed status values (Location schema: running|stopped|idle)
    loc.status = (action === "disable") ? "stopped" : "running";
    await loc.save();
    io.emit("alert", { type: "admin_control", busId, action });
    res.json({ success: true, busId, status: loc.status });
  } catch (e) {
    console.error("Admin control error:", e);
    res.status(500).json({ error: e.message });
  }
});

/* Admin: CSV report */
app.get("/api/admin/report/:routeId", requireJwtRole("admin"), async (req, res) => {
  try {
    const { routeId } = req.params;
    const buses = await Location.find({ routeId }).lean();
    if (!buses.length) return res.status(404).json({ error: "No buses for this route" });
    const fields = ["busId", "latitude", "longitude", "speed", "occupancy", "capacity", "status", "updatedAt"];
    const parser = new Parser({ fields });
    const csv = parser.parse(buses);
    res.setHeader("Content-disposition", `attachment; filename=${routeId}_report.csv`);
    res.set("Content-Type", "text/csv");
    res.status(200).send(csv);
  } catch (e) {
    console.error("Report error:", e);
    res.status(500).json({ error: e.message });
  }
});

/* Debug route list */
app.get("/api", (req, res) => {
  const routes = [];
  if (app._router && app._router.stack) {
    app._router.stack.forEach(mw => {
      if (mw.route && mw.route.path) {
        const methods = Object.keys(mw.route.methods).map(m => m.toUpperCase()).join(", ");
        routes.push({ methods, path: mw.route.path });
      }
    });
  }
  res.json({ available_routes: routes });
});

/* Socket handlers */
io.on("connection", (socket) => {
  console.log("Socket connected:", socket.id);
  socket.on("join_fleet", (room) => { if (room) socket.join(room); });
  socket.on("request_snapshot", async () => {
    const docs = await Location.find({}).lean().exec();
    socket.emit("fleet", docs);
  });
});

/* Start */
server.listen(PORT, () => console.log(`🚀 Server+Socket running on ${PORT}`));

// serve static client (public folder)
const publicPath = path.join(__dirname, 'public');
app.use(express.static(publicPath));

// SPA fallback: serve index for non-API GETs (optional)
app.get('*', (req, res) => {
  if (req.method === 'GET' && !req.path.startsWith('/api') && req.path !== '/health') {
    return res.sendFile(path.join(publicPath, 'index.html'));
  }
  // else let other handlers run or 404
  res.status(404).end();
});
