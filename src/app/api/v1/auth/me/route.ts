import { getCurrentUser } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";
export async function GET() {
  try { return json({ user: await getCurrentUser() }); } catch (e) { return errorResponse(e); }
}
