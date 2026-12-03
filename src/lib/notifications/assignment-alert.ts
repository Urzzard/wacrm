import type { Notification } from "@/types";

/**
 * [Salesland] Attention-grabbing alerts for "a conversation was assigned
 * to you" while the CRM tab is not in front of the agent (another tab,
 * minimized window, another app focused):
 *
 *   - the tab title flashes ("🔔 (2) New assignment" ⇄ normal title),
 *   - the favicon gets a red badge with the pending count,
 *   - a short chime plays,
 *   - a sticky toast with "Open conversation" waits for the agent.
 *
 * None of this needs the Notification permission, so it works on plain
 * http:// LAN deployments where the Web Notifications API is blocked.
 *
 * Pure logic lives here (unit-tested); the DOM/audio side effects live
 * in src/hooks/use-assignment-alerts.ts.
 */

/** One sonner toast id, so new assignments update it instead of stacking. */
export const ASSIGNMENT_TOAST_ID = "assignment-alert";

/** Title flip interval. */
export const FLASH_INTERVAL_MS = 1000;

/** Ids remembered for replay dedupe (Realtime can resend on reconnect). */
export const SEEN_LIMIT = 200;

/**
 * Whether a realtime `notifications` INSERT should raise an alert for
 * this user. RLS already scopes the stream to the recipient; the
 * user_id check is defence in depth. Mutates `seen` (bounded).
 */
export function shouldAlertForNotification(
  n: Partial<Notification> | null | undefined,
  userId: string,
  seen: Set<string>,
): boolean {
  if (!n?.id) return false;
  if (n.type !== "conversation_assigned") return false;
  if (n.user_id !== userId) return false;
  if (n.read_at) return false;
  if (seen.has(n.id)) return false;
  seen.add(n.id);
  if (seen.size > SEEN_LIMIT) {
    const oldest = seen.values().next().value;
    if (oldest !== undefined) seen.delete(oldest);
  }
  return true;
}

/**
 * The agent is "away" when the tab is hidden (other tab, minimized) or
 * visible but without focus (another window on top).
 */
export function isAgentAway(doc: {
  visibilityState: DocumentVisibilityState;
  hasFocus: () => boolean;
}): boolean {
  return doc.visibilityState !== "visible" || !doc.hasFocus();
}

/** Text drawn on the favicon badge. */
export function badgeLabel(pending: number): string {
  if (pending <= 0) return "";
  return pending > 9 ? "9+" : String(pending);
}

/**
 * Toast description: the notification body (written by the DB trigger),
 * with a "+N more" suffix when several assignments piled up.
 */
export function toastDescription(
  body: string | null | undefined,
  fallback: string,
  extra: number,
  moreLabel: (count: number) => string,
): string {
  const base = body?.trim() || fallback;
  return extra > 0 ? `${base} ${moreLabel(extra)}` : base;
}
