import mongoose from "mongoose";

// A phone or tablet that can receive push notifications for a user.
const DeviceSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    token: { type: String, required: true, unique: true, trim: true },
    provider: { type: String, enum: ["expo"], default: "expo" },
    platform: { type: String, enum: ["ios", "android"], required: true },
    appVersion: { type: String, default: null },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export default mongoose.models.Device || mongoose.model("Device", DeviceSchema);
