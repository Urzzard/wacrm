"use client";

import { useAssignmentAlerts } from "@/hooks/use-assignment-alerts";

/**
 * [Salesland] Headless. Mount ONCE per signed-in dashboard tab so
 * "conversation assigned to you" alerts (flashing title, favicon badge,
 * chime, sticky toast) fire on every dashboard page.
 */
export function AssignmentAlertsListener() {
  useAssignmentAlerts();
  return null;
}
