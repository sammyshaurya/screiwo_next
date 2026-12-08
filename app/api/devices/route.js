import { auth } from "@clerk/nextjs/server";
import { connectdb } from "@/app/lib/db";
import Device from "@/app/models/Device.model";

const EXPO_TOKEN = /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/;
const PLATFORMS = new Set(["ios", "android"]);

async function readBody(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

/**
 * Registers this device's push token for the signed-in user.
 * A token moves to whoever signed in last on that device.
 */
export async function POST(req) {
  const { userId } = await auth();
  if (!userId) {
    return Response.json({ message: "Unauthorized access." }, { status: 401 });
  }

  const { token, platform, appVersion } = await readBody(req);
  if (typeof token !== "string" || !EXPO_TOKEN.test(token.trim())) {
    return Response.json({ message: "A valid Expo push token is required." }, { status: 400 });
  }
  if (!PLATFORMS.has(platform)) {
    return Response.json({ message: "platform must be ios or android." }, { status: 400 });
  }

  await connectdb();
  await Device.updateOne(
    { token: token.trim() },
    {
      $set: {
        userId,
        platform,
        provider: "expo",
        appVersion: typeof appVersion === "string" ? appVersion.slice(0, 32) : null,
        lastSeenAt: new Date(),
      },
    },
    { upsert: true }
  );

  return Response.json({ success: true }, { status: 200 });
}

/** Removes the token on sign-out so the device stops getting this user's alerts. */
export async function DELETE(req) {
  const { userId } = await auth();
  if (!userId) {
    return Response.json({ message: "Unauthorized access." }, { status: 401 });
  }

  const { token } = await readBody(req);
  if (typeof token !== "string" || !token.trim()) {
    return Response.json({ message: "token is required." }, { status: 400 });
  }

  await connectdb();
  await Device.deleteOne({ token: token.trim(), userId });
  return Response.json({ success: true }, { status: 200 });
}
