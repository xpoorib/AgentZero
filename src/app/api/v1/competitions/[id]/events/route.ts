import { prisma } from "@/lib/db";
import { errorResponse, json } from "@/lib/http";

/**
 * GET .../events            -> JSON list (polling clients)
 * GET .../events?stream=1   -> Server-Sent Events stream of new events.
 * Both are backed by real ExecutionEvent rows — nothing is simulated.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const url = new URL(req.url);
    // Competitions/results are shareable by design (public arena), so reads
    // are not owner-gated — but the competition must exist, and streams are
    // time-boxed below. Hidden-test outputs are redacted at the source
    // (competition/results routes); events carry only phase messages.
    const exists = await prisma.competition.findUnique({ where: { id }, select: { id: true } });
    if (!exists) return json({ error: { code: "NOT_FOUND", message: "Competition not found" } }, 404);
    if (url.searchParams.get("stream") !== "1") {
      const since = url.searchParams.get("since");
      const events = await prisma.executionEvent.findMany({
        where: { competitionId: id, ...(since ? { createdAt: { gt: new Date(since) } } : {}) },
        orderBy: { createdAt: "asc" }, take: 500,
      });
      return json({ events });
    }
    const encoder = new TextEncoder();
    let closed = false;
    const stream = new ReadableStream({
      async start(controller) {
        let last: Date | null = null;
        const tick = async () => {
          if (closed) return;
          try {
            const events = await prisma.executionEvent.findMany({
              where: { competitionId: id, ...(last ? { createdAt: { gt: last } } : {}) },
              orderBy: { createdAt: "asc" }, take: 200,
            });
            for (const e of events) {
              last = e.createdAt;
              controller.enqueue(encoder.encode(`id: ${e.createdAt.getTime()}\ndata: ${JSON.stringify(e)}\n\n`));
            }
            if (!events.length) controller.enqueue(encoder.encode(`: heartbeat ${Date.now()}\n\n`));
          } catch { /* stream closing */ }
        };
        const timer = setInterval(tick, 1500);
        // Hard lifetime cap: clients reconnect (arena page re-subscribes).
        const maxLifetime = setTimeout(() => { closed = true; clearInterval(timer); try { controller.close(); } catch {} }, 10 * 60_000);
        await tick();
        req.signal.addEventListener("abort", () => { closed = true; clearInterval(timer); clearTimeout(maxLifetime); try { controller.close(); } catch {} });
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive" } });
  } catch (e) { return errorResponse(e); }
}
