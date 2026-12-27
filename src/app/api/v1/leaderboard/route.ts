import { computeLeaderboard } from "@/lib/engine";
import { errorResponse, json } from "@/lib/http";
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const period = url.searchParams.get("period") || "ALL";
    const periodDays = period === "30D" ? 30 : period === "90D" ? 90 : period === "7D" ? 7 : undefined;
    const rows = await computeLeaderboard({
      language: url.searchParams.get("language") || undefined,
      category: url.searchParams.get("category") || undefined,
      difficulty: url.searchParams.get("difficulty") || undefined,
      provider: url.searchParams.get("provider") || undefined,
      periodDays,
    });
    return json({ leaderboard: rows, period, note: "Scores are shrinkage-adjusted means over verified evaluations; Wilson intervals show success-rate uncertainty. Demonstration agents are labelled." });
  } catch (e) { return errorResponse(e); }
}
