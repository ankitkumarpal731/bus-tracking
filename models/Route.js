const mongoose = require("mongoose");

const StopSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  latitude: { type: Number, required: true, min: -90, max: 90 },
  longitude: { type: Number, required: true, min: -180, max: 180 },
  order: { type: Number, required: true, min: 0 }
}, { _id: false });

const PolyPointSchema = new mongoose.Schema({
  latitude: { type: Number, required: true, min: -90, max: 90 },
  longitude: { type: Number, required: true, min: -180, max: 180 }
}, { _id: false });

const RouteSchema = new mongoose.Schema({
  routeId: { type: String, required: true, unique: true, index: true, trim: true },
  name: { type: String, required: true, trim: true },
  stops: { type: [StopSchema], default: [] },
  polyline: { type: [PolyPointSchema], default: [] }
}, {
  timestamps: true
});

// Optional: ensure index on routeId (mongoose will create but better to be explicit)
RouteSchema.index({ routeId: 1 }, { unique: true });

module.exports = mongoose.model("Route", RouteSchema);
