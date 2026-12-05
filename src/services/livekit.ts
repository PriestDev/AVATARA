import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
export async function createRoomToken(identity: string, room: string) {
  const { LIVEKIT_API_KEY: k, LIVEKIT_API_SECRET: s, LIVEKIT_URL: url } = process.env;
  if (!k || !s || !url) throw new Error("LIVEKIT_NOT_CONFIGURED");
  const at = new AccessToken(k, s, { identity, ttl: "10m" });
  at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true });
  return { token: await at.toJwt(), url };
}
export async function testLivekit() {
  const { LIVEKIT_API_KEY: k, LIVEKIT_API_SECRET: s, LIVEKIT_URL: u } = process.env;
  await new RoomServiceClient(u!.replace(/^wss:/, "https:").replace(/^ws:/, "http:"), k!, s!).listRooms();
}
