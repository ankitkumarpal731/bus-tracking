// server.js — Final Full Version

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
const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI || "mongodb+srv://ankitkumarpal731_db_user:Ankit731@cluster0.evdpt8j.mongodb.net/bustracking?retryWrites=true&w=majority";
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASS = process.env.ADMIN_PASS || "secret123";
const DRIVER_API_KEY = process.env.DRIVER_API_KEY || "driver123";
const JWT_SECRET = process.env.JWT_SECRET || "dev_secret_change_me";
const JWT_EXP = process.env.JWT_EXP || "8h";

// MODELS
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

/* ---------------------------
   Serve Static Frontend
   --------------------------- */
const publicPath = path.join(__dirname, "public");
app.use(express.static(publicPath));

app.get("/", (req, res) => {
  res.sendFile(path.join(publicPath, "index.html"));
});

app.get("/health", (req, res) => res.json({ status: "ok" }));

/* ---------------------------
   Auth helpers
   --------------------------- */
function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXP });
}

function verifyTokenFromHeader(req) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) return null;
  const token = auth.split(" ")[1];
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (e) {
    return null;
  }
}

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
   Auth routes
   --------------------------- */
app.post("/api/auth/login", async (req, res) => {
  const { username, password } = req.body;
  if (username === ADMIN_USER && password === ADMIN_PASS) {
    const token = signToken({ sub: ADMIN_USER, role: "admin", username: ADMIN_USER });
    return res.json({ token, role: "admin", expiresIn: JWT_EXP });
  }
  return res.status(401).json({ error: "Invalid credentials" });
});

app.post("/api/auth/passenger", (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: "userId required" });
  const token = signToken({ sub: userId, role: "passenger", userId });
  return res.json({ token, role: "passenger", expiresIn: JWT_EXP });
});

/* ---------------------------
   Utility functions
   --------------------------- */
const toRad = d => d * Math.PI / 180;
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function projectPointOnPolyline(lat, lon, polyline) {
  if (!Array.isArray(polyline) || polyline.length < 2) return null;
  let totalDist = 0, min = Infinity, nearest = null;
  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i], b = polyline[i + 1];
    const seg = haversineKm(a.latitude, a.longitude, b.latitude, b.longitude);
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
   API routes
   --------------------------- */
// Example: add/update route
app.post("/api/route", requireJwtRole("admin"), async (req, res) => {
  const { routeId, name, stops, polyline } = req.body;
  if (!routeId || !Array.isArray(stops)) return res.status(400).json({ error: "Missing routeId or stops" });
  const normalized = stops.map((s, idx) => ({
    name: s.name || `Stop ${idx + 1}`,
    latitude: Number(s.latitude),
    longitude: Number(s.longitude),
    order: idx
  }));
  const doc = await Route.findOneAndUpdate(
    { routeId },
    { routeId, name: name || routeId, stops: normalized, polyline: polyline || [] },
    { new: true, upsert: true }
  );
  res.json({ success: true, route: doc });
});

// Location update
app.post("/api/location/update", async (req, res) => {
  if (DRIVER_API_KEY) {
    const key = req.header("x-api-key");
    if (!key || key !== DRIVER_API_KEY) return res.status(401).json({ error: "Unauthorized driver" });
  }
  const { busId, latitude, longitude, speed, routeId, occupancy, capacity, status } = req.body;
  if (!busId || typeof latitude !== "number" || typeof longitude !== "number") return res.status(400).json({ error: "Missing busId/latitude/longitude" });

  const prev = await Location.findOne({ busId }).lean().exec();
  const deltaKm = prev ? haversineKm(prev.latitude, prev.longitude, latitude, longitude) : 0;
  const update = { latitude, longitude, updatedAt: new Date(), speed, occupancy, capacity, routeId };
  update.status = (status && ["running", "stopped", "idle"].includes(status))
    ? status
    : ((typeof speed === "number" && speed < 1) ? "stopped" : "running");
  update.totalDistanceKm = Number(((prev?.totalDistanceKm || 0) + deltaKm).toFixed(4));

  const location = await Location.findOneAndUpdate({ busId }, { $set: update }, { new: true, upsert: true });
  io.emit("location", location);
  io.emit("occupancy", { busId, occupancy: location.occupancy, capacity: location.capacity });
  return res.json({ success: true, location });
});

// ETA endpoint
app.get("/api/eta/:busId", async (req, res) => {
  const busId = req.params.busId;
  const loc = await Location.findOne({ busId }).lean().exec();
  if (!loc) return res.status(404).json({ error: "Bus not found" });
  if (!loc.routeId) return res.status(400).json({ error: "Bus has no routeId" });
  const routeDoc = await Route.findOne({ routeId: loc.routeId }).lean().exec();
  if (!routeDoc || !routeDoc.polyline.length) return res.status(400).json({ error: "Route polyline missing" });
  const proj = projectPointOnPolyline(loc.latitude, loc.longitude, routeDoc.polyline);
  const remainingKm = Math.max(0, proj.totalDistKm - proj.nearest.distAlongKm);
  const avgSpeed = loc.speed > 0 ? loc.speed : 20;
  const etaMinutes = Math.round((remainingKm / avgSpeed) * 60);
  return res.json({ busId, eta_minutes: etaMinutes, distance_remaining_km: remainingKm });
});

/* ---------------------------
   Socket handlers
   --------------------------- */
io.on("connection", (socket) => {
  console.log("Socket connected:", socket.id);
  socket.on("join_fleet", (room) => { if (room) socket.join(room); });
  socket.on("request_snapshot", async () => {
    const docs = await Location.find({}).lean().exec();
    socket.emit("fleet_snapshot", docs);
  });
});

/* ---------------------------
   Start
   --------------------------- */
server.listen(PORT, () => console.log(`🚀 Server+Socket running on port ${PORT}`));
