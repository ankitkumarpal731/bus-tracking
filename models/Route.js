const mongoose = require("mongoose");

const StopSchema = new mongoose.Schema({
  name: String,
  latitude: Number,
  longitude: Number,
  order: Number
});

const RouteSchema = new mongoose.Schema({
  routeId: { type: String, required: true, unique: true },
  name: String,
  stops: [StopSchema],
  polyline: [{ latitude: Number, longitude: Number }]
});

module.exports = mongoose.model("Route", RouteSchema);
