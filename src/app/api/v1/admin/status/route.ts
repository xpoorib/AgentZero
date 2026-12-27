import { getCurrentUser, requireUser, ApiError } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";
import { getQueueStatus } from "@/lib/engine";
import { resolveRunnerMode, sandboxImage } from "@/lib/runner";
import { betaSummary } from "@/lib/beta";

/** Admin-only operational status: queue depth, failed/expired jobs, runner + beta posture. */
export async function GET() {
  try {
    const user = await getCurrentUser();
    requireUser(user);
    if (user.role !== "ADMIN") throw new ApiError(403, "Admin role required", "FORBIDDEN");
    const [queue, runnerMode] = await Promise.all([getQueueStatus(), resolveRunnerMode()]);
    return json({
      queue,
      runner: {
        mode: runnerMode,
        requested: process.env.RUNNER_MODE || "auto",
        sandboxImage: sandboxImage(),
      },
      beta: betaSummary(),
      time: new Date().toISOString(),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
