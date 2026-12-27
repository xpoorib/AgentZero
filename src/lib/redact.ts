/**
 * Public-view redaction for competition results.
 *
 * Competitions/results are shareable by design (public arena + report URLs),
 * but hidden-test failure *output* can leak hidden assertion details
 * (expected vs actual values), and raw patch text is owner evidence rather
 * than public data. Non-owner/non-admin viewers receive participant results
 * with those fields stripped; owners and admins see everything.
 */
export function isOwnerOrAdmin(user: { id: string; role: string } | null, ownerId: string | null | undefined): boolean {
  if (!user) return false;
  return user.role === "ADMIN" || (!!ownerId && user.id === ownerId);
}

export function redactTestResults<T extends { kind: string; output?: string | null }>(tests: T[] | undefined | null): T[] {
  if (!tests) return [];
  return tests.map((t) => (t.kind === "HIDDEN" ? { ...t, output: null } : t));
}

export function redactParticipant<P extends { patchText?: string | null; testResults?: any[] }>(p: P): P {
  return {
    ...p,
    patchText: null,
    testResults: redactTestResults(p.testResults),
  };
}
