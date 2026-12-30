import { siteRequest } from "../../../ballfront/server/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const limits = new Map<string, { start: number; calls: number }>();
export async function POST(request: Request) {
  const reply = (body: object, status = 200) =>
    Response.json(body, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  const origin = request.headers.get("origin");
  if (
    origin &&
    origin !== new URL(request.url).origin &&
    !["https://", "http://"].some((scheme) => origin === scheme + request.headers.get("host"))
  ) {
    return reply({ notice: "Geçersiz istek" }, 403);
  }
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 32768
  ) {
    return reply({ notice: "Geçersiz istek" }, 400);
  }
  const data = await request.text();
  if (data.length > 32768) return reply({ notice: "Geçersiz istek" }, 413);
  let body;
  try {
    body = JSON.parse(data);
  } catch {
    return reply({ notice: "Geçersiz istek" }, 400);
  }
  const ip =
    request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  const now = Date.now();
  if (limits.size > 4096) limits.clear();
  if (body?.op === "join") {
    const counter = limits.get(ip);
    if (!counter || now - counter.start > 60000) limits.set(ip, { start: now, calls: 1 });
    else if (++counter.calls > 60) return reply({ notice: "Biraz bekle" }, 429);
  }
  try {
    const handle = new URL(request.url).searchParams.get("theatre") === "world"
      ? (await import("../../../ballfront/.world-runtime/server/site")).siteRequest
      : siteRequest;
    return reply(await handle(body));
  } catch (error) {
    console.error("[api/ballfront]", error);
    return reply({ notice: "Oda bağlantısı kurulamadı. Lütfen tekrar dene." }, 503);
  }
}
