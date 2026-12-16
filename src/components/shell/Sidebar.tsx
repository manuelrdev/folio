import {
  Award, BarChart3, BookMarked, ChevronsLeft, ChevronsRight, Clock, Globe, Headphones,
  Image as ImageIcon, LayoutDashboard, Layers, Library, Plus, Search, Settings, Tags, Users, Library as SeriesIcon,
  RefreshCw, FolderHeart, Building2,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useDismiss } from "../../hooks/useDismiss";
import { LANGS, useT } from "../../lib/i18n";
import { isMac, modKey } from "../../lib/platform";
import { titlebarProps } from "../../lib/windowDrag";
import { useLibrary } from "../../store/library";
import { useRouter, type Route } from "../../store/router";
import { useSettings, type BackdropPreset } from "../../store/settings";
import { useUpdater } from "../../store/updater";
import { Icon } from "../common/Icon";
import { useUI } from "../../store/ui";
import { useEnrich } from "../../store/enrich";

function same(a: Route, b: Route) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function NavItem({
  icon, label, count, route, collapsed, onContext,
}: { icon: ReactNode; label: string; count?: number; route: Route; collapsed: boolean; onContext?: (e: React.MouseEvent) => void }) {
  const current = useRouter((s) => s.route);
  const go = useRouter((s) => s.go);
  const active = same(current, route) || (route.name === "explore" && current.name === "filter" && (current.kind + "s") === route.kind);
  return (
    <button
      onClick={() => go(route)}
      onContextMenu={onContext}
      title={collapsed ? label : undefined}
      className={`group relative flex w-full items-center gap-3 rounded-lg px-2.5 py-[7px] text-[13px] transition-colors ${
        active ? "bg-white/[0.07] text-ink" : "text-ink-soft hover:bg-white/[0.04] hover:text-ink"
      } ${collapsed ? "justify-center" : ""}`}
    >
      {active && <motion.span layoutId="nav-active" className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-accent" />}
      <span className={active ? "text-accent" : ""}>{icon}</span>
      {!collapsed && <span className="flex-1 truncate text-left">{label}</span>}
      {!collapsed && count !== undefined && <span className="text-[11px] tabular-nums text-ink-faint">{count}</span>}
    </button>
  );
}

function Group({ title, collapsed, onAdd, children }: { title: string; collapsed: boolean; onAdd?: () => void; children: ReactNode }) {
  return (
    <div className="mt-5">
      {!collapsed ? (
        <div className="mb-1 flex items-center justify-between px-2.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-faint">{title}</span>
          {onAdd && (
            <button onClick={onAdd} className="rounded p-0.5 text-ink-faint hover:bg-white/10 hover:text-ink" aria-label={`Add ${title}`}>
              <Plus size={13} />
            </button>
          )}
        </div>
      ) : (
        <div className="mx-auto mb-2 h-px w-6 bg-line" />
      )}
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

const PRESETS: { id: BackdropPreset; label: string }[] = [
  { id: "galaxy", label: "Galaxy / Event Horizon" },
  { id: "starfield", label: "Starfield & Constellations" },
  { id: "aurora", label: "Aurora Nebula Mesh" },
  { id: "picture", label: "Atmospheric Picture" },
];

export function Sidebar() {
  const t = useT();
  const collapsed = useSettings((s) => s.sidebarCollapsed);
  const setSetting = useSettings((s) => s.set);
  const backdrop = useSettings((s) => s.backdrop);
  const lang = useSettings((s) => s.language);
  const books = useLibrary((s) => s.books);
  const scopes = useLibrary((s) => s.scopes);
  const collections = useLibrary((s) => s.collections);
  const scan = useLibrary((s) => s.scan);
  const current = useUpdater((s) => s.current);
  const status = useUpdater((s) => s.status);
  const check = useUpdater((s) => s.check);
  const setModal = useUpdater((s) => s.setModal);
  const openPalette = useUI((s) => s.setPalette);
  const openScopeEditor = useUI((s) => s.openScopeEditor);
  const openCollectionEditor = useUI((s) => s.openCollectionEditor);
  const go = useRouter((s) => s.go);
  const [popover, setPopover] = useState<null | "backdrop" | "lang">(null);
  const popRef = useRef<HTMLDivElement>(null);
  useDismiss(popRef, () => setPopover(null), "[data-popover-toggle]", !!popover);

  const counts = useMemo(() => {
    const authors = new Set<string>();
    const genres = new Set<string>();
    const series = new Set<string>();
    const publishers = new Set<string>();
    let audio = 0, book = 0, comic = 0, multi = 0;
    for (const b of books) {
      b.authors.forEach((a) => authors.add(a));
      b.genres.forEach((g) => genres.add(g));
      if (b.series) series.add(b.series.toLowerCase());
      if (b.publisher) publishers.add(b.publisher.toLowerCase());
      if (b.categories.includes("audio")) audio++;
      if (b.categories.includes("book")) book++;
      if (b.categories.includes("comic")) comic++;
      if (b.formats.length > 1) multi++;
    }
    return { authors: authors.size, genres: genres.size, series: series.size, publishers: publishers.size, audio, book, comic, multi };
  }, [books]);

  const ic = 17;
  return (
    <aside
      className="relative z-20 flex h-full shrink-0 flex-col border-r border-line chrome-bar transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{ width: collapsed ? 68 : "var(--sidebar-w)" }}
    >
      {/* header: on macOS a 32px strip for the traffic lights, then logo + title on the row beneath */}
      <div {...titlebarProps} className="shrink-0 select-none">
        {isMac && <div className="h-8" />}
        <div className={`relative flex items-center ${isMac ? "h-11 pb-1" : "h-14"} ${collapsed ? "justify-center px-2" : isMac ? "justify-center px-10" : "gap-2 pl-4 pr-3"}`}>
          {!collapsed && (
            <div className={`flex min-w-0 items-center gap-2 ${isMac ? "" : "flex-1"}`}>
              <img src="/logo.png" alt="" className="h-7 w-7 shrink-0 rounded-lg shadow-[0_0_12px_-2px_var(--theme-glow-1)]" draggable={false} />
              <span className="text-[15px] font-semibold tracking-tight">Folio</span>
            </div>
          )}
          <button
            onClick={() => setSetting("sidebarCollapsed", !collapsed)}
            className={`rounded-md p-1.5 text-ink-faint hover:bg-white/10 hover:text-ink ${isMac && !collapsed ? "absolute right-3 top-1/2 -translate-y-1/2" : ""}`}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
          </button>
        </div>
      </div>

      <div className="px-3">
        <button
          onClick={() => openPalette(true)}
          className={`flex w-full items-center gap-2 rounded-lg border border-line bg-white/[0.03] px-2.5 py-2 text-[13px] text-ink-faint transition-colors hover:border-line-strong hover:text-ink-soft ${collapsed ? "justify-center" : ""}`}
        >
          <Search size={15} />
          {!collapsed && (
            <>
              <span className="flex-1 text-left">{t("search")}…</span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-sans text-[10px]">{modKey} K</kbd>
            </>
          )}
        </button>
      </div>

      <nav className="no-scrollbar flex-1 overflow-y-auto px-3 pb-4 pt-3">
        <NavItem icon={<LayoutDashboard size={ic} />} label={t("dashboard")} route={{ name: "dashboard" }} collapsed={collapsed} />

        <Group title={t("explore")} collapsed={collapsed}>
          <NavItem icon={<Users size={ic} />} label={t("authors")} count={counts.authors} route={{ name: "explore", kind: "authors" }} collapsed={collapsed} />
          <NavItem icon={<Tags size={ic} />} label={t("genres")} count={counts.genres} route={{ name: "explore", kind: "genres" }} collapsed={collapsed} />
          <NavItem icon={<SeriesIcon size={ic} />} label={t("series")} count={counts.series} route={{ name: "explore", kind: "series" }} collapsed={collapsed} />
          <NavItem icon={<Building2 size={ic} />} label={t("publishers")} count={counts.publishers} route={{ name: "explore", kind: "publishers" }} collapsed={collapsed} />
        </Group>

        <Group title={t("libraries")} collapsed={collapsed}>
          <NavItem icon={<Headphones size={ic} />} label={t("audiobooks")} count={counts.audio} route={{ name: "library", kind: "audio" }} collapsed={collapsed} />
          <NavItem icon={<BookMarked size={ic} />} label={t("books")} count={counts.book} route={{ name: "library", kind: "book" }} collapsed={collapsed} />
          <NavItem icon={<Layers size={ic} />} label={t("comics")} count={counts.comic} route={{ name: "library", kind: "comic" }} collapsed={collapsed} />
          <NavItem icon={<Library size={ic} />} label={t("multi")} count={counts.multi} route={{ name: "library", kind: "multi" }} collapsed={collapsed} />
        </Group>

        <Group title={t("scopes")} collapsed={collapsed} onAdd={() => openScopeEditor(null)}>
          {scopes.map((s) => (
            <NavItem
              key={s.id}
              icon={<Icon name={s.icon} size={ic} />}
              label={s.name}
              route={{ name: "scope", id: s.id }}
              collapsed={collapsed}
              onContext={(e) => {
                e.preventDefault();
                openScopeEditor(s);
              }}
            />
          ))}
        </Group>

        <Group title={t("collections")} collapsed={collapsed} onAdd={() => openCollectionEditor(null)}>
          {collections.map((c) => (
            <NavItem
              key={c.id}
              icon={<FolderHeart size={ic} />}
              label={c.name}
              count={c.bookIds.length}
              route={{ name: "collection", id: c.id }}
              collapsed={collapsed}
              onContext={(e) => {
                e.preventDefault();
                openCollectionEditor(c);
              }}
            />
          ))}
          {!collections.length && !collapsed && <div className="px-2.5 py-1 text-[12px] text-ink-faint">No collections yet</div>}
        </Group>

        <Group title={t("reading")} collapsed={collapsed}>
          <NavItem icon={<BarChart3 size={ic} />} label={t("statistics")} route={{ name: "stats" }} collapsed={collapsed} />
          <NavItem icon={<Clock size={ic} />} label={t("history")} route={{ name: "history" }} collapsed={collapsed} />
          <NavItem icon={<Award size={ic} />} label={t("achievements")} route={{ name: "achievements" }} collapsed={collapsed} />
        </Group>
      </nav>

      {scan.running && !collapsed && (
        <div className="mx-3 mb-2 rounded-lg border border-line bg-white/[0.03] px-3 py-2 text-[11px] text-ink-soft">
          <div className="flex items-center gap-2">
            <RefreshCw size={12} className="animate-spin text-accent" />
            {scan.phase === "discovering" ? "Scanning folders…" : `Indexing ${scan.done}/${scan.total}`}
          </div>
          {scan.total > 0 && (
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
              <div className="progress-fill h-full" style={{ width: `${(scan.done / scan.total) * 100}%` }} />
            </div>
          )}
        </div>
      )}

      <EnrichPill collapsed={collapsed} />
      {/* footer utility bar */}
      <div className={`relative flex shrink-0 items-center gap-1 border-t border-line px-3 py-2.5 ${collapsed ? "flex-col" : ""}`}>
        <FooterBtn toggle label="Backdrop" onClick={() => setPopover(popover === "backdrop" ? null : "backdrop")}><ImageIcon size={16} /></FooterBtn>
        <FooterBtn toggle label="Language" onClick={() => setPopover(popover === "lang" ? null : "lang")}><Globe size={16} /></FooterBtn>
        <FooterBtn label={t("settings")} onClick={() => go({ name: "settings" })}><Settings size={16} /></FooterBtn>
        <div className="flex-1" />
        <button
          onClick={() => (status === "available" ? setModal(true) : check(true))}
          title={t("checkUpdates")}
          className="group flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] text-ink-faint hover:bg-white/10 hover:text-ink"
        >
          <span className="relative">
            <RefreshCw size={13} className={status === "checking" ? "animate-spin" : ""} />
            {status === "available" && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-accent shadow-[0_0_8px_var(--theme-accent)]" />}
          </span>
          {!collapsed && <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono tabular-nums">v{current}</span>}
        </button>
        <AnimatePresence>
          {status === "none" && !collapsed && (
            <motion.span
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              className="absolute -top-7 right-3 rounded-md bg-elevated px-2 py-1 text-[11px] text-ink-soft shadow"
            >
              You’re up to date
            </motion.span>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {popover && (
            <motion.div
              ref={popRef}
              initial={{ opacity: 0, y: 6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="glass-strong absolute bottom-12 left-3 z-50 w-60 origin-bottom-left rounded-xl p-1.5 shadow-2xl"
              onMouseLeave={() => setPopover(null)}
            >
              {popover === "backdrop" &&
                PRESETS.map((p) => (
                  <PopItem key={p.id} active={backdrop === p.id} onClick={() => setSetting("backdrop", p.id)}>{p.label}</PopItem>
                ))}
              {popover === "lang" &&
                LANGS.map((l) => (
                  <PopItem key={l.code} active={lang === l.code} onClick={() => setSetting("language", l.code)}>{l.label}</PopItem>
                ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </aside>
  );
}

function FooterBtn({ children, label, onClick, toggle }: { children: ReactNode; label: string; onClick: () => void; toggle?: boolean }) {
  return (
    <button data-popover-toggle={toggle || undefined} onClick={onClick} title={label} aria-label={label} className="rounded-md p-1.5 text-ink-faint hover:bg-white/10 hover:text-ink">
      {children}
    </button>
  );
}

function PopItem({ children, active, onClick }: { children: ReactNode; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] ${active ? "bg-white/10 text-ink" : "text-ink-soft hover:bg-white/5"}`}
    >
      {children}
      {active && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
    </button>
  );
}

/** "Enriching library 4 / 15…" while covers / metadata are being fetched in the background. */
function EnrichPill({ collapsed }: { collapsed: boolean }) {
  const meta = useEnrich((s) => s.meta);
  const covers = useEnrich((s) => s.covers);
  const total = meta.total + covers.total;
  const done = Math.min(total, meta.done + covers.done);
  const label = `Enriching library ${Math.min(done + 1, total)} / ${total}…`;
  return (
    <AnimatePresence>
      {total > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 6 }}
          title={meta.current ? `${label} ${meta.current}` : label}
          className={`mx-3 mb-2 flex items-center gap-2 rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[11.5px] text-ink-soft ${collapsed ? "justify-center px-0" : ""}`}
        >
          <RefreshCw size={12} className="shrink-0 animate-spin text-accent" />
          {!collapsed && <span className="truncate tabular-nums">{label}</span>}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
