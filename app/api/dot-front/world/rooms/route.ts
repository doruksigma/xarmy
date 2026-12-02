import { checkRoomOrigin, roomResponse } from "@/lib/dot-front-room";
import { createWorldRoom, worldRoomJson } from "@/lib/dot-front-world-room";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return roomResponse(async () => {
    checkRoomOrigin(request);
    const body = await worldRoomJson(request);
    return createWorldRoom(body.country, body.options);
  }, 201);
}
