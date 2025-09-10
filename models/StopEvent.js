const mongoose = require("mongoose");

const StopEventSchema = new mongoose.Schema({
  busId: String,
  routeId: String,
  stopIndex: Number,
  stopName: String,
  event: { type: String, enum: ["arrival", "departure"] },
  ts: { type: Date, default: Date.now },
  dwellSeconds: Number
}, { timestamps: true });

module.exports = mongoose.model("StopEvent", StopEventSchema);
