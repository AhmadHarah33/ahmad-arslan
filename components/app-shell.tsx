"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useEffect, useRef, useState } from "react";
import type { AssigneeLite, Company, Profile } from "@/lib/types";
import { isHead } from "@/lib/permissions";
import { useT } from "@/lib/i18n/provider";
import { roleKey } from "@/lib/i18n/roles";
import CommandPalette from "@/components/search/command-palette";
import NotificationsBell from "@/components/notifications-bell";
import Toaster from "@/components/toaster";
import MobileDrawer from "@/components/mobile-drawer";
import { Avatar } from "@/components/avatar";
import { profileImageUrl } from "@/lib/storage";
import { applyTheme } from "@/lib/theme";
import type { ThemeMode } from "@/lib/theme";
import { saveTheme } from "@/app/(app)/settings/actions";
import type { BackgroundStyle } from "@/lib/types";
import { MarsTile, MarsWordmark } from "@/components/mars-mark";
import { DesktopSidebar, Sidebar, SidebarLink } from "@/components/ui/sidebar";
import {
  IconBook2,
  IconClockPlus,
  IconHome,
  IconLayoutKanban,
  IconLogout,
  IconMoon,
  IconNote,
  IconTemplate,
  IconFileText,
  IconPackage,
  IconSearch,
  IconSettings,
  IconShieldCheck,
  IconSun,
  IconUsers,
  IconUsersGroup,
} from "@tabler/icons-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", key: "nav.home", icon: HomeIcon },
  { href: "/tasks", key: "nav.tasks", icon: TasksIcon },
  { href: "/customers", key: "nav.customers", icon: CustomersIcon },
  { href: "/agreements", key: "nav.agreements", icon: AgreementsIcon },
  { href: "/spare-parts", key: "nav.parts", icon: PartsIcon },
  { href: "/catalog", key: "nav.catalog", icon: CatalogIcon },
  { href: "/overtime", key: "nav.overtime", icon: OvertimeIcon },
  { href: "/documents", key: "nav.documents", icon: DocumentsIcon },
] as const;

// Pages that get a slot in the phone's bottom bar (icons only). Everything
// else is in the side menu (swipe left, or tap the avatar).
const MOBILE_TABS: string[] = ["/", "/tasks", "/agreements", "/customers", "/spare-parts"];

export default function AppShell({
  profile,
  teammates,
  companies,
  bgStyle,
  bgBlur,
  children,
}: {
  profile: Profile;
  teammates: AssigneeLite[];
  companies: Company[];
  bgStyle: BackgroundStyle;
  bgBlur: number;
  children: React.ReactNode;
}) {
  const t = useT();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeBrand = searchParams.get("brand") ?? "";
  const [expandedTree, setExpandedTree] = useState<Set<"customers" | "parts">>(
    () => new Set(activeBrand ? (["customers", "parts"] as const) : [])
  );
  const [hoverTree, setHoverTree] = useState<"customers" | "parts" | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function hoverIn(id: "customers" | "parts") {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
    setHoverTree(id);
  }
  function hoverOut() {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHoverTree(null), 160);
  }
  function toggleTree(id: "customers" | "parts") {
    setExpandedTree((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  // Settings is its own page now (profile, picture, e-mail, password, look).
  const openSettings = () => router.push("/settings");
  const [searchOpen, setSearchOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // Desktop sidebar: open by default, collapsed to icons with the « button
  // (or Ctrl+\). The choice is remembered on this computer.
  const [railOpen, setRailOpenState] = useState(true);
  useEffect(() => {
    if (localStorage.getItem("sidebar.open") === "0") setRailOpenState(false);
  }, []);
  const setRailOpen: React.Dispatch<React.SetStateAction<boolean>> = (v) =>
    setRailOpenState((prev) => {
      const next = typeof v === "function" ? v(prev) : v;
      localStorage.setItem("sidebar.open", next ? "1" : "0");
      return next;
    });
  const userMenuRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<ThemeMode>(
    (profile.theme_mode as ThemeMode) ?? "light"
  );

  // The home page carries its own search button in its header (no top bar).
  useEffect(() => {
    const open = () => setSearchOpen(true);
    window.addEventListener("app:open-search", open);
    return () => window.removeEventListener("app:open-search", open);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setRailOpen((v) => !v);
      }
      if (e.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Close the account menu on any click outside it.
  useEffect(() => {
    if (!userMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!userMenuRef.current?.contains(e.target as Node)) setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [userMenuOpen]);

  const nav = [
    ...NAV,
    ...(isHead(profile)
      ? ([
          { href: "/notes", key: "nav.notes", icon: NotesIcon },
          { href: "/report-templates", key: "nav.reportTemplates", icon: TemplatesIcon },
          { href: "/admin", key: "nav.team", icon: TeamIcon },
        ] as const)
      : []),
  ];

  const tabLink = (href: string) => {
    const item = nav.find((n) => n.href === href);
    if (!item) return null;
    return (
      <Link
        key={href}
        href={href}
        aria-label={t(item.key)}
        aria-current={active(href) ? "page" : undefined}
        className={`relative flex h-12 items-center justify-center transition-colors ${
          active(href) ? "text-ink" : "text-ink-faint"
        }`}
      >
        <item.icon className="h-[25px] w-[25px]" />
        <span
          aria-hidden
          className={`absolute bottom-1 h-1 w-1 rounded-full bg-ink transition-all duration-300 ${
            active(href) ? "scale-100 opacity-100" : "scale-0 opacity-0"
          }`}
        />
      </Link>
    );
  };

  function active(href: string) {
    if (href === "/") return pathname === "/";
    return pathname.startsWith(href);
  }

  // Light/dark straight from the rail — applied instantly, saved to the profile.
  function pickMode(next: ThemeMode) {
    setMode(next);
    applyTheme(profile.theme_accent ?? "sky", next);
    void saveTheme(profile.theme_accent ?? "sky", next);
  }

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  const others = teammates.filter((t) => t.id !== profile.id);

  return (
    <div className="min-h-screen">
      {/* Canvas the app frame floats on */}
      <div className="app-bg" aria-hidden="true" />

      <div className="flex min-h-screen gap-3 md:pr-3">
        {/* Desktop sidebar: a plain fixed column that makes room for itself
            (the page moves over, nothing is covered). Collapses to icons. */}
        <div className="relative z-40 hidden shrink-0 md:block">
          <div className="sticky top-0 h-screen">
            <Sidebar open={railOpen} setOpen={setRailOpen}>
              <DesktopSidebar className="justify-between gap-4 border-r border-surface-border bg-surface-soft">
                <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
                  {/* Brand, and the collapse button */}
                  <div className={`flex items-center gap-1 pt-1 ${railOpen ? "" : "flex-col gap-2"}`}>
                    <Link href="/" className="flex min-w-0 flex-1 items-center gap-2.5 px-0.5">
                      <MarsTile size={railOpen ? 34 : 34} />
                      {railOpen && <MarsWordmark size={15} />}
                    </Link>
                    <button
                      type="button"
                      onClick={() => setRailOpen((v) => !v)}
                      aria-label={railOpen ? t("shell.collapse") : t("shell.expand")}
                      title={`${railOpen ? t("shell.collapse") : t("shell.expand")} (Ctrl+\\)`}
                      aria-expanded={railOpen}
                      className="icon-btn h-8 w-8 shrink-0 text-ink-faint hover:text-ink"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 transition-transform ${railOpen ? "" : "rotate-180"}`} aria-hidden="true">
                        <path d="m11 17-5-5 5-5M18 17l-5-5 5-5" />
                      </svg>
                    </button>
                  </div>

                  {/* Pages */}
                  <nav className="mt-6 flex flex-col gap-1">
                    {nav.map((item) => {
                      const treeId =
                        item.key === "nav.customers"
                          ? "customers"
                          : item.key === "nav.parts"
                          ? "parts"
                          : null;
                      const onThisPage = active(item.href);
                      const on = treeId ? onThisPage && !activeBrand : onThisPage;
                      const row = (
                        <SidebarLink
                          link={{
                            label: t(item.key),
                            href: item.href,
                            icon: (
                              <item.icon
                                className={`h-5 w-5 shrink-0 ${on ? "text-ink" : "text-ink-muted"}`}
                              />
                            ),
                          }}
                          active={on}
                          className={cn(
                            "min-w-0 flex-1 rounded-md px-2.5 py-2 transition hover:bg-ink/[0.05]",
                            on && "bg-ink/[0.07] font-semibold"
                          )}
                        />
                      );

                      if (!treeId) return <div key={item.href}>{row}</div>;

                      // Open when pinned with the arrow, or while the pointer is over the
                      // arrow or its list. The close is delayed a beat (hoverOut) so moving
                      // from the item down into the list never flickers.
                      const pinned = expandedTree.has(treeId);
                      const show = railOpen && (pinned || hoverTree === treeId);
                      const links = [
                        ...(treeId === "customers"
                          ? [{ key: "none", href: "/customers?brand=__none__", label: t("customers.noBrand"), on: onThisPage && activeBrand === "__none__" }]
                          : []),
                        ...companies.map((c) => ({
                          key: c.id,
                          href: `${item.href}?brand=${c.id}`,
                          label: c.name,
                          on: onThisPage && activeBrand === c.id,
                        })),
                      ];
                      return (
                        <div key={item.href}>
                          <div className="flex items-center gap-1">
                            {row}
                            {railOpen && (
                              <button
                                type="button"
                                onClick={() => toggleTree(treeId)}
                                onMouseEnter={() => hoverIn(treeId)}
                                onMouseLeave={hoverOut}
                                aria-expanded={show}
                                aria-label={t(treeId === "customers" ? "customers.brands" : "parts.brands")}
                                className="icon-btn h-6 w-6 shrink-0"
                              >
                                <ChevronIcon
                                  className={`h-3.5 w-3.5 transition-transform duration-300 ${show ? "rotate-180" : ""}`}
                                />
                              </button>
                            )}
                          </div>

                          <div
                            aria-hidden={!show}
                            onMouseEnter={() => hoverIn(treeId)}
                            onMouseLeave={hoverOut}
                            className="grid transition-[grid-template-rows,opacity,visibility] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
                            style={{
                              gridTemplateRows: show ? "1fr" : "0fr",
                              opacity: show ? 1 : 0,
                              visibility: show ? "visible" : "hidden",
                            }}
                          >
                            <div className="overflow-hidden">
                              <div className="ml-4 mt-0.5 space-y-0.5 border-l border-surface-border pl-2.5">
                                {links.map((l, i) => (
                                  <div
                                    key={l.key}
                                    className="transition duration-300 ease-out"
                                    style={{
                                      opacity: show ? 1 : 0,
                                      transform: show ? "none" : "translateY(-6px)",
                                      transitionDelay: show ? `${Math.min(i, 8) * 25}ms` : "0ms",
                                    }}
                                  >
                                    <TreeLink href={l.href} label={l.label} active={l.on} />
                                  </div>
                                ))}
                                {companies.length === 0 && (
                                  <p className="px-2 py-1 text-xs text-ink-faint">—</p>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </nav>
                </div>

                {/* Bottom: light/dark, settings, account */}
                <div className="flex flex-col gap-1 border-t border-surface-border pt-3">
                  <NotificationsBell variant="row" label={railOpen ? t("notif.title") : undefined} />
                  <SidebarLink
                    link={{
                      label: mode === "dark" ? t("shell.light") : t("shell.dark"),
                      onClick: () => pickMode(mode === "dark" ? "light" : "dark"),
                      icon:
                        mode === "dark" ? (
                          <SunIcon className="h-5 w-5 shrink-0 text-ink-muted" />
                        ) : (
                          <MoonIcon className="h-5 w-5 shrink-0 text-ink-muted" />
                        ),
                    }}
                    className="rounded-md px-2.5 py-2 transition hover:bg-ink/[0.05]"
                  />
                  <SidebarLink
                    link={{
                      label: t("shell.settings"),
                      onClick: () => openSettings(),
                      icon: <GearIcon className="h-5 w-5 shrink-0 text-ink-muted" />,
                    }}
                    className="rounded-md px-2.5 py-2 transition hover:bg-ink/[0.05]"
                  />

                  {/* Account — click for the sign-out menu */}
                  <div className="relative mt-1" ref={userMenuRef}>
                    <button
                      onClick={() => setUserMenuOpen((v) => !v)}
                      aria-haspopup="menu"
                      aria-expanded={userMenuOpen}
                      className="flex w-full items-center gap-2 rounded-xl py-1 text-left transition hover:opacity-90"
                    >
                      <Avatar
                        id={profile.id}
                        name={profile.full_name || profile.first_name || "User"}
                        src={profileImageUrl(profile.avatar_path)}
                        size={36}
                      />
                      {railOpen && (
                        <>
                          <span className="min-w-0 flex-1 leading-tight">
                            <span className="block truncate text-[13px] font-semibold text-ink">
                              {profile.full_name || profile.first_name || "User"}
                            </span>
                            <span className="block truncate text-[11px] text-ink-faint">
                              {t(roleKey(profile.role))}
                            </span>
                          </span>
                          <ChevronIcon
                            className={`h-4 w-4 shrink-0 text-ink-faint transition-transform ${
                              userMenuOpen ? "rotate-180" : ""
                            }`}
                          />
                        </>
                      )}
                    </button>

                    {userMenuOpen && (
                      <div
                        role="menu"
                        className="glass glass-strong animate-pop absolute bottom-full left-0 z-30 mb-1 w-56 overflow-hidden rounded-2xl border border-surface-border py-1"
                      >
                        <button
                          role="menuitem"
                          onClick={() => {
                            setUserMenuOpen(false);
                            openSettings();
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-ink transition hover:bg-surface-soft"
                        >
                          <GearIcon className="h-4 w-4" />
                          {t("shell.settings")}
                        </button>
                        <button
                          role="menuitem"
                          onClick={signOut}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-sm text-red-600 transition hover:bg-surface-soft"
                        >
                          <SignOutIcon className="h-4 w-4" />
                          {t("shell.signOut")}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </DesktopSidebar>
            </Sidebar>
          </div>
        </div>

        {/* App frame */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile top bar */}
          <header className="sticky top-0 z-20 flex items-center justify-between border-b border-surface-border bg-[rgb(var(--canvas))] py-1.5 pl-4 pr-2 md:hidden">
            <Link href="/" className="flex items-center gap-2.5">
              <MarsTile size={34} />
              <MarsWordmark size={15} />
            </Link>
            <div className="flex items-center">
              <button
                onClick={() => setSearchOpen(true)}
                aria-label={t("shell.search")}
                className="flex h-11 w-11 items-center justify-center rounded-md text-ink-muted transition hover:bg-surface-soft hover:text-ink"
              >
                <SearchIcon className="h-5 w-5" />
              </button>
              <NotificationsBell variant="icon" />
              <button
                onClick={() => setMoreOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={moreOpen}
                aria-label={t("shell.menu")}
                className="flex h-11 w-11 items-center justify-center rounded-full"
              >
                <Avatar
                  id={profile.id}
                  name={profile.full_name || profile.first_name || "User"}
                  src={profileImageUrl(profile.avatar_path)}
                  size={30}
                />
              </button>
            </div>
          </header>

          {/* Pages run to 1720px rather than the old max-w-6xl (1152px): every
              screen here is a board, a table or a card grid, all of which just
              fit more per row as they widen. The cap and the main's own padding
              are what keep content off the panel's corners on a very wide
              monitor, instead of letting a row stretch edge to edge. */}
          <main className="flex-1 px-4 pb-36 pt-4 md:px-6 md:pb-8 md:pt-5 xl:px-8">
            <div className="mx-auto w-full max-w-[1720px]">{children}</div>
          </main>
        </div>
      </div>

      {/* Mobile bottom tab bar: the five main pages, icons only. */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-center border-t border-surface-border bg-surface/95 px-1 pt-1.5 backdrop-blur md:hidden"
        style={{ paddingBottom: "calc(0.5rem + env(safe-area-inset-bottom))" }}
      >
        {MOBILE_TABS.map((href) => tabLink(href))}
      </nav>

      <MobileDrawer
        open={moreOpen}
        onOpenChange={setMoreOpen}
        name={profile.full_name || profile.first_name || "User"}
        roleLabel={t(roleKey(profile.role))}
        profileId={profile.id}
        avatarSrc={profileImageUrl(profile.avatar_path)}
        items={nav.filter((n) => !MOBILE_TABS.includes(n.href)) as any}
        dark={mode === "dark"}
        onToggleDark={() => pickMode(mode === "dark" ? "light" : "dark")}
        onSearch={() => setSearchOpen(true)}
        onSignOut={signOut}
      />

      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
      <Toaster />
    </div>
  );
}

/* --- inline icons (no dependency) --- */
function HomeIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconHome stroke={1.8} {...(p as object)} />;
}
function TasksIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconLayoutKanban stroke={1.8} {...(p as object)} />;
}
function CustomersIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconUsers stroke={1.8} {...(p as object)} />;
}
function AgreementsIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconShieldCheck stroke={1.8} {...(p as object)} />;
}
function PartsIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconPackage stroke={1.8} {...(p as object)} />;
}
function CatalogIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconBook2 stroke={1.8} {...(p as object)} />;
}
function OvertimeIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconClockPlus stroke={1.8} {...(p as object)} />;
}
function DocumentsIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconFileText stroke={1.8} {...(p as object)} />;
}
function TemplatesIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconTemplate stroke={1.8} {...(p as object)} />;
}

function NotesIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconNote stroke={1.8} {...(p as object)} />;
}
function TeamIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconUsersGroup stroke={1.8} {...(p as object)} />;
}
// One brand entry under the Customers/Parts tree in the sidebar.
function TreeLink({
  href,
  label,
  active,
}: {
  href: string;
  label: string;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      prefetch
      className={`block truncate rounded-lg px-2 py-1.5 text-[13px] font-medium transition ${
        active
          ? "bg-surface-soft text-ink"
          : "text-ink-faint hover:bg-surface-soft hover:text-ink"
      }`}
    >
      {label}
    </Link>
  );
}

function ChevronIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function SearchIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconSearch stroke={1.8} {...(p as object)} />;
}
function SunIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconSun stroke={1.8} {...(p as object)} />;
}
function MoonIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconMoon stroke={1.8} {...(p as object)} />;
}
function GearIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconSettings stroke={1.8} {...(p as object)} />;
}
function SignOutIcon(p: React.SVGProps<SVGSVGElement>) {
  return <IconLogout stroke={1.8} {...(p as object)} />;
}
