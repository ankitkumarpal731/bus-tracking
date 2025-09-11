const mongoose = require("mongoose");

const LocationSchema = new mongoose.Schema({
  busId: { type: String, required: true, unique: true, index: true },
  latitude: {
    type: Number,
    required: true,
    min: -90,
    max: 90
  },
  longitude: {
    type: Number,
    required: true,
    min: -180,
    max: 180
  },
  speed: {
    type: Number,
    default: 0,
    min: 0
  },
  avgSpeed: {
    type: Number,
    default: 0,
    min: 0
  },
  occupancy: {
    type: Number,
    default: 0,
    min: 0
  },
  capacity: {
    type: Number,
    default: 0,
    min: 0
  },
  status: {
    type: String,
    enum: ["running", "stopped", "idle"],
    default: "idle"
  },
  routeId: {
    type: String,
    default: null
  },
  totalDistanceKm: {
    type: Number,
    default: 0,
    min: 0
  }
}, {
  timestamps: true // adds createdAt and updatedAt automatically
});

// Optional: ensure indexes are created (in production, create indexes separately)
LocationSchema.index({ busId: 1 }, { unique: true });

module.exports = mongoose.model("Location", LocationSchema);
