import { checkRoomOrigin, roomResponse } from "@/lib/dot-front-room";
import { joinWorldRoom, worldRoomJson } from "@/lib/dot-front-world-room";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return roomResponse(async () => {
    checkRoomOrigin(request);
    const body = await worldRoomJson(request);
    return joinWorldRoom(body.code, body.country);
  });
}
