"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { conversationHref } from "@/lib/notifications/browser-notify";
import {
  ASSIGNMENT_TOAST_ID,
  FLASH_INTERVAL_MS,
  badgeLabel,
  isAgentAway,
  shouldAlertForNotification,
  toastDescription,
} from "@/lib/notifications/assignment-alert";
import type { Notification } from "@/types";

/**
 * [Salesland] Alerts for conversations assigned to the signed-in agent:
 * flashing tab title + favicon badge while away, a chime, and a sticky
 * toast. See src/lib/notifications/assignment-alert.ts for the rules.
 *
 * Mount ONCE per dashboard tab (<AssignmentAlertsListener /> in the
 * dashboard shell). Listens to realtime INSERTs on `notifications`;
 * RLS (`auth.uid() = user_id`) limits the stream to the agent's own rows.
 */
export function useAssignmentAlerts(): void {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const router = useRouter();
  const t = useTranslations("AssignmentAlerts");

  // Latest translator/router for the long-lived realtime callback, so a
  // re-render doesn't tear the channel down.
  const tRef = useRef(t);
  const routerRef = useRef(router);
  useEffect(() => {
    tRef.current = t;
    routerRef.current = router;
  });

  useEffect(() => {
    if (!userId) return;

    const supabase = createClient();
    const seen = new Set<string>();
    let cancelled = false;

    // Assignments since the agent last looked at this tab.
    let pending = 0;
    // Assignments folded into the visible toast.
    let toastCount = 0;

    // ---- Title flashing ------------------------------------------------
    let flashTimer: ReturnType<typeof setInterval> | null = null;
    let baseTitle = "";
    let flashOn = false;

    const alertTitle = () => tRef.current("flashTitle", { count: pending });

    const startFlashing = () => {
      if (flashTimer) return;
      baseTitle = document.title;
      flashOn = true;
      document.title = alertTitle();
      flashTimer = setInterval(() => {
        flashOn = !flashOn;
        document.title = flashOn ? alertTitle() : baseTitle;
      }, FLASH_INTERVAL_MS);
    };

    const stopFlashing = () => {
      if (!flashTimer) return;
      clearInterval(flashTimer);
      flashTimer = null;
      document.title = baseTitle;
    };

    // ---- Favicon badge -------------------------------------------------
    let faviconBackup: { el: HTMLLinkElement; href: string }[] | null = null;
    let baseIcon: HTMLImageElement | null = null;

    const iconLinks = () =>
      Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'));

    const loadBaseIcon = (href: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        if (baseIcon) return resolve(baseIcon);
        const img = new Image();
        img.onload = () => {
          baseIcon = img;
          resolve(img);
        };
        img.onerror = () => resolve(null);
        img.src = href;
      });

    const setFaviconBadge = async () => {
      const links = iconLinks();
      if (!faviconBackup) {
        faviconBackup = links.map((el) => ({ el, href: el.href }));
      }
      const original = faviconBackup[0]?.href;
      const img = original ? await loadBaseIcon(original) : null;
      if (cancelled || pending === 0) return;

      const size = 32;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      if (img) ctx.drawImage(img, 0, 0, size, size);

      const r = 9;
      const cx = size - r;
      const cy = r;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = "#e11d48";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeLabel(pending), cx, cy + 1);

      const url = canvas.toDataURL("image/png");
      for (const { el } of faviconBackup) el.href = url;
      if (faviconBackup.length === 0) {
        // No <link rel="icon"> to reuse — add one and remember to drop it.
        const el = document.createElement("link");
        el.rel = "icon";
        el.href = url;
        document.head.appendChild(el);
        faviconBackup = [{ el, href: "" }];
      }
    };

    const clearFaviconBadge = () => {
      if (!faviconBackup) return;
      for (const { el, href } of faviconBackup) {
        if (href) el.href = href;
        else el.remove();
      }
      faviconBackup = null;
    };

    // ---- Chime -----------------------------------------------------------
    // Browsers only let audio start after a user gesture on the page, so
    // the AudioContext is created/resumed on the first click or key press.
    let audio: AudioContext | null = null;
    const unlockAudio = () => {
      try {
        audio ??= new AudioContext();
        if (audio.state === "suspended") void audio.resume();
      } catch {
        // No Web Audio — the visual signals still work.
      }
    };

    const chime = () => {
      if (!audio || audio.state !== "running") return;
      const t0 = audio.currentTime;
      for (const [freq, delay] of [
        [880, 0],
        [1318.5, 0.16],
      ] as const) {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t0 + delay);
        gain.gain.exponentialRampToValueAtTime(0.25, t0 + delay + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + 0.45);
        osc.connect(gain).connect(audio.destination);
        osc.start(t0 + delay);
        osc.stop(t0 + delay + 0.5);
      }
    };

    // ---- Toast -----------------------------------------------------------
    const showToast = (n: Partial<Notification>) => {
      const tr = tRef.current;
      toastCount += 1;
      const conversationId = n.conversation_id;
      toast(tr("toastTitle"), {
        id: ASSIGNMENT_TOAST_ID,
        description: toastDescription(n.body, tr("fallbackBody"), toastCount - 1, (count) =>
          tr("more", { count }),
        ),
        duration: Infinity,
        closeButton: true,
        onDismiss: () => {
          toastCount = 0;
        },
        action: conversationId
          ? {
              label: tr("open"),
              onClick: () => {
                toastCount = 0;
                routerRef.current.push(conversationHref(conversationId));
              },
            }
          : undefined,
      });
    };

    // ---- Wiring ----------------------------------------------------------
    const acknowledge = () => {
      if (isAgentAway(document)) return;
      pending = 0;
      stopFlashing();
      clearFaviconBadge();
    };

    const onAssignment = (n: Partial<Notification>) => {
      chime();
      showToast(n);
      if (!isAgentAway(document)) return;
      pending += 1;
      startFlashing();
      void setFaviconBadge();
    };

    window.addEventListener("pointerdown", unlockAudio, true);
    window.addEventListener("keydown", unlockAudio, true);
    window.addEventListener("focus", acknowledge);
    document.addEventListener("visibilitychange", acknowledge);

    const channel = supabase
      .channel(`assignment-alerts:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const n = payload.new as Partial<Notification>;
          if (!shouldAlertForNotification(n, userId, seen)) return;
          onAssignment(n);
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
      window.removeEventListener("pointerdown", unlockAudio, true);
      window.removeEventListener("keydown", unlockAudio, true);
      window.removeEventListener("focus", acknowledge);
      document.removeEventListener("visibilitychange", acknowledge);
      stopFlashing();
      clearFaviconBadge();
      void audio?.close();
    };
  }, [userId]);
}
