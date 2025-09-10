const mongoose = require("mongoose");

const LocationSchema = new mongoose.Schema({
  busId: { type: String, required: true, unique: true },
  latitude: Number,
  longitude: Number,
  speed: Number,
  avgSpeed: Number,
  occupancy: Number,
  capacity: Number,
  status: { type: String, enum: ["running", "stopped", "idle"], default: "idle" },
  routeId: String,
  totalDistanceKm: { type: Number, default: 0 },
  updatedAt: Date
}, { timestamps: true });

module.exports = mongoose.model("Location", LocationSchema);
