import { checkRoomOrigin, roomResponse, roomToken } from "@/lib/dot-front-room";
import { actInWorldRoom, getWorldRoom, worldRoomJson } from "@/lib/dot-front-world-room";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ code: string }> };

export async function GET(request: Request, context: Context) {
  return roomResponse(async () => {
    const { code } = await context.params;
    return { room: await getWorldRoom(code, roomToken(request)) };
  });
}

export async function POST(request: Request, context: Context) {
  return roomResponse(async () => {
    checkRoomOrigin(request);
    const { code } = await context.params;
    return { room: await actInWorldRoom(code, roomToken(request), await worldRoomJson(request)) };
  });
}
