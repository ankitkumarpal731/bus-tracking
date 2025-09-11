const mongoose = require("mongoose");

const StopEventSchema = new mongoose.Schema({
  busId: { type: String, required: true, trim: true, index: true },
  routeId: { type: String, required: true, trim: true, index: true },
  stopIndex: { type: Number, required: true, min: 0 },
  stopName: { type: String, required: true, trim: true },
  event: { type: String, enum: ["arrival", "departure"], required: true },
  ts: { type: Date, default: Date.now },
  dwellSeconds: { type: Number, default: 0, min: 0 }
}, {
  timestamps: true
});

// Helpful compound index: query by bus + route + time
StopEventSchema.index({ busId: 1, routeId: 1, ts: -1 });

module.exports = mongoose.model("StopEvent", StopEventSchema);
