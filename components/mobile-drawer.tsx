"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/provider";
import type { StringKey } from "@/lib/i18n/dictionary";
import { Avatar } from "@/components/avatar";

export type DrawerItem = {
  href: string;
  key: StringKey;
  icon: (p: React.SVGProps<SVGSVGElement>) => JSX.Element;
};

const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
const DURATION = 320;

// Phone side menu. Slides in from the right: swipe left anywhere in the
// middle band of the screen (not from an edge, where the browser's own back
// gesture lives), or tap the avatar. While the finger is down the panel
// follows it; let go past a third of the way (or with a quick flick) and it
// opens, otherwise it springs back. Swipe right, tap outside or press Escape
// to close.
//
// Swipes that start on something that scrolls sideways (the task board),
// on a text field, a signature pad, or while a window is open are left alone.
export default function MobileDrawer({
  open,
  onOpenChange,
  name,
  roleLabel,
  profileId,
  avatarSrc,
  items,
  dark,
  onToggleDark,
  onSearch,
  onSignOut,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  roleLabel: string;
  profileId: string;
  avatarSrc: string | null;
  items: DrawerItem[];
  dark: boolean;
  onToggleDark: () => void;
  onSearch: () => void;
  onSignOut: () => void;
}) {
  const t = useT();
  const pathname = usePathname();
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  // Mounted while open or animating, so a closed drawer costs nothing.
  const [shown, setShown] = useState(open);
  const openRef = useRef(open);
  openRef.current = open;

  const width = () => panel.current?.offsetWidth ?? Math.min(window.innerWidth * 0.86, 340);

  // Put the panel at `offset` px from fully open (0 = open, width = closed).
  function place(offset: number, animate: boolean) {
    const p = panel.current;
    const b = backdrop.current;
    if (!p || !b) return;
    const w = width();
    const tr = animate ? `transform ${DURATION}ms ${EASE}` : "none";
    p.style.transition = tr;
    p.style.transform = `translate3d(${Math.max(0, Math.min(w, offset))}px,0,0)`;
    b.style.transition = animate ? `opacity ${DURATION}ms ${EASE}` : "none";
    b.style.opacity = String(1 - Math.max(0, Math.min(w, offset)) / w);
  }

  // Open/close requests from outside (avatar tap, link tap, Escape).
  useEffect(() => {
    if (open) {
      setShown(true);
      requestAnimationFrame(() => requestAnimationFrame(() => place(0, true)));
    } else if (shown) {
      place(width(), true);
      const id = setTimeout(() => setShown(false), DURATION);
      return () => clearTimeout(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Close when the page changes.
  useEffect(() => {
    if (openRef.current) onOpenChange(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // No page scrolling underneath; Escape closes.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onOpenChange(false);
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  // The swipe.
  useEffect(() => {
    const phone = window.matchMedia("(max-width: 767px)");
    let start: { x: number; y: number; t: number; wasOpen: boolean } | null = null;
    let mode: "undecided" | "drag" | "ignore" = "ignore";
    let lastX = 0;
    let lastT = 0;
    let velocity = 0;

    const blocked = (target: EventTarget | null) => {
      let el = target as HTMLElement | null;
      // A window (task, report, search…) is open: it locks page scrolling.
      if (document.body.style.overflow === "hidden") return true;
      while (el && el !== document.body) {
        if (el.matches?.("input, textarea, select, canvas, [contenteditable], [data-no-swipe]")) return true;
        if (el.scrollWidth > el.clientWidth + 2) {
          const ox = getComputedStyle(el).overflowX;
          if (ox === "auto" || ox === "scroll") return true;
        }
        el = el.parentElement;
      }
      return false;
    };

    function onStart(e: TouchEvent) {
      if (!phone.matches || e.touches.length !== 1) return;
      const tch = e.touches[0];
      const w = window.innerWidth;
      const h = window.innerHeight;
      const wasOpen = openRef.current;
      if (!wasOpen) {
        // Middle band only, away from both edges.
        if (tch.clientY < h * 0.18 || tch.clientY > h * 0.85) return;
        if (tch.clientX < w * 0.12 || tch.clientX > w * 0.96) return;
        if (blocked(e.target)) return;
      }
      start = { x: tch.clientX, y: tch.clientY, t: e.timeStamp, wasOpen };
      lastX = tch.clientX;
      lastT = e.timeStamp;
      velocity = 0;
      mode = "undecided";
    }

    function onMove(e: TouchEvent) {
      if (!start || mode === "ignore") return;
      const tch = e.touches[0];
      const dx = tch.clientX - start.x;
      const dy = tch.clientY - start.y;
      if (mode === "undecided") {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        const horizontal = Math.abs(dx) > Math.abs(dy) * 1.4;
        const rightWay = start.wasOpen ? dx > 0 : dx < 0;
        if (!horizontal || !rightWay) {
          mode = "ignore";
          return;
        }
        mode = "drag";
        if (!start.wasOpen) setShown(true);
      }
      const dt = e.timeStamp - lastT;
      if (dt > 0) velocity = (tch.clientX - lastX) / dt;
      lastX = tch.clientX;
      lastT = e.timeStamp;
      const w = width();
      place(start.wasOpen ? dx : w + dx, false);
    }

    function onEnd() {
      if (!start) return;
      if (mode === "drag") {
        const w = width();
        const dx = lastX - start.x;
        const travelled = Math.abs(dx) / w;
        const flick = Math.abs(velocity) > 0.45;
        const toggle = travelled > 0.33 || flick;
        const nextOpen = start.wasOpen ? !toggle : toggle;
        if (nextOpen === openRef.current) place(nextOpen ? 0 : w, true);
        if (!nextOpen && !openRef.current) setTimeout(() => setShown(false), DURATION);
        onOpenChange(nextOpen);
      }
      start = null;
      mode = "ignore";
    }

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!shown) return null;

  const active = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  const row =
    "flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-[15px] font-medium text-ink transition active:scale-[0.98] hover:bg-surface-soft";

  return (
    <div className="fixed inset-0 z-50 md:hidden" data-drawer>
      <div
        ref={backdrop}
        className="absolute inset-0 bg-black/30 backdrop-blur-[2px]"
        style={{ opacity: 0 }}
        onClick={() => onOpenChange(false)}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={t("shell.menu")}
        data-drawer
        className="absolute inset-y-0 right-0 flex w-[86vw] max-w-[340px] flex-col bg-[rgb(var(--canvas))] shadow-2xl"
        style={{
          transform: "translate3d(100%,0,0)",
          paddingTop: "calc(1rem + env(safe-area-inset-top))",
          paddingBottom: "calc(1rem + env(safe-area-inset-bottom))",
          borderTopLeftRadius: 28,
          borderBottomLeftRadius: 28,
        }}
      >
        {/* Who you are → settings */}
        <Link href="/settings" className="mx-4 flex items-center gap-3 rounded-2xl p-2 transition hover:bg-surface-soft">
          <Avatar id={profileId} name={name} src={avatarSrc} size={52} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-bold text-ink">{name}</span>
            <span className="block truncate text-xs text-ink-muted">{roleLabel}</span>
          </span>
          <span className="text-ink-faint">›</span>
        </Link>

        {/* Quick search */}
        <button
          type="button"
          onClick={() => {
            onOpenChange(false);
            setTimeout(onSearch, 120);
          }}
          className="card mx-4 mt-4 flex h-12 items-center gap-2.5 rounded-2xl px-4 text-left text-sm text-ink-faint"
        >
          <SearchGlyph />
          {t("shell.searchPlaceholder")}
        </button>

        <nav className="mt-4 flex-1 overflow-y-auto px-3">
          {items.map((item) => {
            const on = active(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => onOpenChange(false)}
                className={`${row} ${on ? "bg-surface-soft font-semibold" : ""}`}
              >
                <item.icon className={`h-[22px] w-[22px] ${on ? "text-ink" : "text-ink-muted"}`} />
                {t(item.key)}
              </Link>
            );
          })}
        </nav>

        <div className="mx-3 border-t border-surface-border pt-2">
          <button type="button" onClick={onToggleDark} className={row}>
            <span className="flex-1 text-left">{t("misc.toggleDark")}</span>
            <span
              aria-hidden
              className={`relative h-6 w-10 rounded-full transition ${dark ? "bg-ink" : "bg-surface-border"}`}
            >
              <span
                className="absolute top-0.5 h-5 w-5 rounded-full bg-surface shadow transition-all"
                style={{ left: dark ? 18 : 2 }}
              />
            </span>
          </button>
          <button type="button" onClick={onSignOut} className={`${row} text-red-600`}>
            {t("shell.signOut")}
          </button>
        </div>
      </div>
    </div>
  );
}

function SearchGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}
