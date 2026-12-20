// Agents in grouped or priority views; parents take their most urgent sub-agent's place.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, exec, home } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// Drops what an agent puts before its title: a status glyph or spinner and the separator
// after it ("✦  Working", "⠋ - Thinking"), and Codex's blinking "[ ! ] " / "[ . ] " mark.
// Stops at an opening bracket or quote, so a title that starts with one ("[web] login") keeps it.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SORTS = [
  { id: "folder", label: "Grouped by folder", icon: "folder" },
  { id: "tab", label: "Grouped by tab", icon: "layers" },
  { id: "tab-opened", label: "Tabs: recently opened", icon: "clock" },
  { id: "tab-responded", label: "Tabs: latest user prompt", icon: "square-pen" },
  { id: "tab-answered", label: "Tabs: latest agent response", icon: "circle-check" },
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const isByTab = (sort) => sort.id.startsWith("tab");
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class Agents extends View {
  init(_props, cx) {
    if (props()?.sortMenu) return;
    this.folded = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts.
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    try { this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]"); } catch { this.pendingPins = []; }
    if (!Array.isArray(this.pendingPins)) this.pendingPins = [];
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    // Folder -> its git repo root (or itself outside a repo), for grouping by folder.
    this.roots = new Map();
    this.rootQueue = new Map();
    cx.timer.every(30000, (cx) => cx.notify());
    cx.timer.every(1000, (cx) => this.resolveRoots(cx));
    this.over = new Map();   // terminal -> when its Claude Code turn ended (see readOver)
    this.looked = new Map(); // terminal -> the turn end you've already looked at
    cx.timer.every(1000, (cx) => this.readOver(cx));
  }

  // Looks up the repo root of folders seen since the last tick; redraws only when one is found.
  // Claude Code keeps telling Herdr "working" while a background shell runs, after
  // its turn is over. Its Stop hook (~/.claude/hooks/herdr-turn-state) leaves a
  // marker per terminal; working + marker reads as done (idle once you've looked).
  readOver(cx) {
    cx.spawn(async (cx) => {
      let out = "";
      try {
        const r = await exec("/bin/sh", ["-c", 'cd "$HOME/.claude/hooks/herdr-turn-state/over" 2>/dev/null && grep -H . -- * 2>/dev/null'], { timeout: 3000 });
        out = r.stdout ?? "";
      } catch {}
      const next = new Map(out.split("\n").filter(Boolean).map((l) => { const i = l.lastIndexOf(":"); return [l.slice(0, i), l.slice(i + 1)]; }));
      const same = next.size === this.over.size && [...next].every(([k, v]) => this.over.get(k) === v);
      this.over = next;
      if (!same) cx.notify();
    });
  }
  turnOver(a) {
    const at = a.status === "working" && this.over?.get(a.address);
    if (!at) return a;
    if (focused()?.agent === a.address && window()?.active) this.looked.set(a.address, at);
    return { ...a, status: this.looked.get(a.address) === at ? "idle" : "done" };
  }

  resolveRoots(cx) {
    if (!this.rootQueue.size) return;
    const queue = [...this.rootQueue.values()];
    this.rootQueue.clear();
    cx.spawn(async (cx) => {
      for (const { key, cwd, machine } of queue) {
        let root = cwd;
        try {
          const r = await exec("git", ["-C", cwd, "rev-parse", "--show-toplevel"], { on: machine, timeout: 5000 });
          if (r.code === 0 && r.stdout.trim()) root = r.stdout.trim();
        } catch {}
        this.roots.set(key, root);
      }
      cx.notify();
    });
  }

  // A tab's folder: its lead terminal's live folder, as its repo root once known.
  folderOf(space, lead) {
    const cwd = lead?.cwd || space.folder || home();
    const key = `${space.machine ?? ""}\u0000${cwd}`;
    if (!this.roots.has(key)) {
      this.roots.set(key, null);
      this.rootQueue.set(key, { key, cwd, machine: space.machine });
    }
    const path = this.roots.get(key) ?? cwd;
    return { id: `fd-${space.machine ?? ""}:${path}`, path, machine: space.machine };
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      const prev = this.changed[a.address];
      if (prev?.s === s) continue;
      // Starting work means someone sent it a message; leaving work means it answered.
      const stamps = s === "working" ? { started: now } : prev?.s === "working" ? { finished: now } : {};
      this.changed[a.address] = { ...prev, s, at: now, ...stamps };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  // Herdr focuses a neighbour when the focused tab closes; go back to the tab focused before it instead.
  followClosedTab() {
    const tab = focused()?.tab;
    if (!tab) return;
    const open = new Set(spaces().flatMap((s) => s.tabs.map((t) => t.id)));
    this.tabHistory = (this.tabHistory ?? []).filter((id) => open.has(id) || id === this.lastTab);
    const wasClosed = this.lastTab && this.lastTab !== tab && !open.has(this.lastTab);
    if (wasClosed) {
      this.tabHistory = this.tabHistory.filter((id) => id !== this.lastTab);
      const previous = this.tabHistory.at(-1);
      if (previous && previous !== tab) {
        this.lastTab = previous;
        run("tab.select", { id: previous });
        return;
      }
    }
    if (tab !== this.lastTab) {
      this.stampTabOpened(tab, open);
      this.tabHistory = [...this.tabHistory.filter((id) => id !== tab), tab].slice(-50);
      this.lastTab = tab;
    }
  }

  stampTabOpened(tab, open) {
    let seen;
    try { seen = JSON.parse(localStorage.getItem("tabOpened") ?? "{}"); } catch { seen = {}; }
    if (!seen || typeof seen !== "object" || Array.isArray(seen)) seen = {};
    for (const id of Object.keys(seen)) if (!open.has(id)) delete seen[id];
    seen[tab] = Date.now();
    this.tabOpened = seen;
    localStorage.setItem("tabOpened", JSON.stringify(seen));
  }

  // When a tab last had the event the sort is about, across its agents and their sub-agents.
  findTabTime(sort, tabId, members, all) {
    if (sort.id === "tab-opened") return this.tabOpened?.[tabId] ?? 0;
    const key = sort.id === "tab-responded" ? "started" : "finished";
    const addresses = members.flatMap((a) => [a.address, ...this.tree(all, a.address).map((k) => k.t.address)]);
    // Before a transition is seen, the time it entered its current state stands in.
    const stampOf = (c) => c?.[key] ?? ((c?.s === "working") === (key === "started") ? c?.at : 0) ?? 0;
    return Math.max(0, ...addresses.map((addr) => stampOf(this.changed[addr])));
  }

  // Names each tab after its top-level agent's title and follows it as the title changes.
  // Sub-agents never name a tab, and a name the user gave is left alone.
  nameTabs(allPanes, all) {
    let set;
    try { set = JSON.parse(localStorage.getItem("autoNames") ?? "{}"); } catch { set = {}; }
    if (!set || typeof set !== "object" || Array.isArray(set)) set = {};
    this.renaming ??= {};
    const parentOf = new Map(all.map((k) => [k.address, k.parent]));
    let dirty = false;
    for (const s of spaces()) for (const tab of s.tabs) {
      if (tab.named && set[tab.id] !== tab.name && this.renaming[tab.id] !== tab.name) continue;
      const lead = allPanes.find((p) => p.tab === tab.id && p.program?.agent && !parentOf.get(p.terminal));
      const want = lead ? title({ name: "", named: false }, lead) : "";
      if (!want || want === tab.name || this.renaming[tab.id] === want) continue;
      this.renaming[tab.id] = want;
      set[tab.id] = want;
      dirty = true;
      run("tab.rename", { id: tab.id, name: want });
    }
    if (dirty) localStorage.setItem("autoNames", JSON.stringify(set));
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  rank(a) {
    return RANK[a.status] ?? 0;
  }

  sortMenu(t) {
    const on = sortOf().id;
    return v_flex()
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("Sort agents"))
      .children(SORTS.map((s) => h_flex()
        .id(`sort-${s.id}`)
        .h(31)
        .px(8)
        .gap(9)
        .rounded(7)
        .items_center()
        .text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click(() => {
          setShared("agents.sort", s.id);
          closeOverlay(props().overlay);
        })
        .child(svg(`mods/workspace-chrome/${s.icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(s.label))
        .when(s.id === on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.foreground)))));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  subRow(t, s, shown, compact) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 14, t.foreground);
    const on = k.address === shown;
    // `hc label <t> task=waiting|ready|done`: waiting on a person, PR open but unmerged, merged or closed.
    const badge = st === "working" || st === "blocked" ? null : { waiting: "Waiting for input", ready: "Ready to merge", done: "Done" }[k.labels?.task];
    const isFinished = k.labels?.task === "done" && Boolean(badge);
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(26)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", el => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).when(isFinished, el => el.line_through()).child(k.name || k.template || k.program?.name || k.address))
      .child(badge
        ? div().flex_none().px(6).h(18).rounded(5).bg((t.done ?? t.dim) + "26").text_size(10.5).font_semibold().text_color(t.done ?? t.foreground).flex().items_center().child(badge)
        : this.status(t, { status: st }, compact));
  }

  // compact: a ! for blocked where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : t.dim + "00");
  }

  render(cx) {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    this.followClosedTab();
    const collapsed = narrow();
    const sort = sortOf();
    let list = agents().map((a) => this.turnOver(a));
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const byPriority = sort.id === "priority";
    const byFolder = sort.id === "folder";
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => RANK[kidStatus(s.t, this.listed)] ?? 0))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    setAgentOrder(list.map((a) => a.address));

    const withKids = (a, i) => {
      const subs = collapsed ? [] : this.tree(all, a.address);
      const r = row(a, i, subs);
      if (this.folded.has(a.address)) return [r];
      const followers = collapsed ? [] : watchers.get(a.address) ?? [];
      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority)), ...followers.map(watcherRow)];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const allPanes = panes();
    const leads = leadPanes(allPanes);
    this.nameTabs(allPanes, all);
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    // Tabs following a Claude subagent (the subagent-tab hook labels their terminal
    // `subagent.parent=<claude>`) sit under that Claude's row instead of on their own.
    const tabSpace = new Map(spaces().flatMap((s) => s.tabs.map((tab) => [tab.id, s.id])));
    const tabOrder = new Map([...tabs.keys()].map((id, i) => [id, i]));
    const shownAgents = new Set(list.map((a) => a.address));
    const watchers = new Map();
    const watcherTabs = new Set();
    for (const k of all) {
      const parent = k.labels?.["subagent.parent"];
      if (!parent || k.state !== "live" || !shownAgents.has(parent)) continue;
      const pane = allPanes.find((p) => p.terminal === k.address);
      const tab = pane && tabs.get(pane.tab);
      if (!tab) continue;
      watcherTabs.add(tab.id);
      if (!watchers.has(parent)) watchers.set(parent, []);
      watchers.get(parent).push({ tab, pane, space: tabSpace.get(tab.id) });
    }
    for (const ws of watchers.values()) ws.sort((x, y) => tabOrder.get(x.tab.id) - tabOrder.get(y.tab.id));
    const labels = new Map(list.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }

    const row = (a, i, subs = []) => {
      const pic = icon(a.program, 16, t.foreground);
      const more = detail.get(a.address);
      // An agent on another machine (`vps/t7`) says which.
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      if (collapsed) {
        return h_flex()
          .id(`ag-${a.address}`)
          .h(26)
          .px(8)
          .flex_none()
          .items_center()
          .gap(4)
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(t.muted).child(String(i + 1)))
          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      // Under a space header the space goes without saying; an automatic tab number says nothing.
      // Without a space header above (priority, pinned) the row names its space.
      const full = byPriority || isPinned;
      const name = full ? a.space_name || label(a) : more ?? (/^\d+$/.test(label(a)) ? a.program?.name || label(a) : label(a));
      return h_flex()
        .id(`ag-${a.address}`)
        .px(8)
        .h(30)
        .flex_none()
        .rounded(8)
        .items_center()
        .gap(9)
        .when(a.focused, (el) => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        .on_click(() => run("pane.focus", { pane: a.pane }))
        // By folder there's no tab header to right-click, so the row opens its tab's menu.
        .when(byFolder, (el) => el.on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: a.tab, space: a.space } } });
        }))
        .when(Boolean(pic), el => el.child(div().id(`agent-fold-${a.address}`)
          .when(subs.length > 0, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          })).child(pic)))
        .child(h_flex().flex_1().min_w(0).gap(5).items_center()
          .child(div().min_w(0).max_w(full && more ? 120 : 200).truncate().text_color(idle ? t.muted : t.foreground).child(name))
          .when(full && Boolean(more), el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`\u00b7 ${more}`))))
        .when(Boolean(machine), el => el.child(div().text_size(10).text_color(t.dim).child(machine)))
        .when(subs.length > 0, el => el.child(fold(a, subs)))
        .when(this.hovered === a.address, el => el.child(pin))
        .when(this.hovered !== a.address && Boolean(when), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
        .child(this.status(t, a, byPriority && !isPinned));
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    // By tab, every tab gets a group in tab order, including ones with no agent.
    if (isByTab(sort)) {
      if (!this.tabOpened) try { this.tabOpened = JSON.parse(localStorage.getItem("tabOpened") ?? "{}"); } catch { this.tabOpened = {}; }
      const tabGroups = [];
      for (const s of spaces()) for (const tab of s.tabs) {
        if (watcherTabs.has(tab.id)) continue;
        const members = rest.filter((a) => a.tab === tab.id);
        // A tab whose only agents are sub-agents already shows under their parent's row; plain shells beside them don't count.
        const hasNestedAgent = allPanes.some((p) => p.tab === tab.id && nested.has(p.terminal));
        if (members.length === 0 && hasNestedAgent) continue;
        tabGroups.push({ id: `tb-${tab.id}`, label: tab.name || "Tab", status: null, members, tab, space: s.id });
      }
      // Array sort is stable, so ties (and the default) keep tab order.
      if (sort.id !== "tab") {
        const time = new Map(tabGroups.map((g) => [g.id, this.findTabTime(sort, g.tab.id, g.members, all)]));
        tabGroups.sort((x, y) => time.get(y.id) - time.get(x.id));
      }
      groups.push(...tabGroups);
    }
    // By folder: one group per folder (repo root when in a repo), its tabs in tab order inside.
    if (byFolder) {
      const folderGroups = new Map();
      for (const s of spaces()) for (const tab of s.tabs) {
        if (watcherTabs.has(tab.id)) continue;
        const members = rest.filter((a) => a.tab === tab.id);
        const hasNestedAgent = allPanes.some((p) => p.tab === tab.id && nested.has(p.terminal));
        if (members.length === 0 && hasNestedAgent) continue;
        const f = this.folderOf(s, leads.get(tab.id));
        if (!folderGroups.has(f.id)) folderGroups.set(f.id, { id: f.id, path: f.path, machine: f.machine, status: null, members: [], tabs: [] });
        const g = folderGroups.get(f.id);
        g.members.push(...members);
        g.tabs.push({ tab, space: s.id, members });
      }
      // Named by the folder; two folders with the same name show their parent too.
      const h = home();
      const base = (p) => (p === h ? "~" : p.split("/").filter(Boolean).at(-1) ?? p);
      const parent = (p) => p.split("/").filter(Boolean).at(-2);
      const count = {};
      for (const g of folderGroups.values()) count[base(g.path)] = (count[base(g.path)] ?? 0) + 1;
      for (const g of folderGroups.values()) {
        const b = base(g.path);
        const name = count[b] > 1 && parent(g.path) ? `${parent(g.path)}/${b}` : b;
        g.label = g.machine ? `${g.machine}: ${name}` : name;
      }
      groups.push(...folderGroups.values());
    }
    for (const a of isByTab(sort) || byFolder ? [] : rest) {
      const r = rankOf(a) || RANK.idle;
      const byTab = isByTab(sort);
      const id = byPriority ? `sec-${r}` : byTab ? `tb-${a.tab}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: byPriority ? SECTION[r] : byTab ? a.tab_name || a.space_name || "Tab" : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
    }

    // A group's header; it folds the group. Folded, it says how many and the most urgent state.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(8)
        .h(30)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .when(Boolean(g.tab), (el) => el.on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: g.tab.id, space: g.space } } });
        }))
        .when(Boolean(g.path), (el) => el.tooltip(g.path).child(svg("mods/workspace-chrome/folder.svg").size(12).flex_none().text_color(t.dim)))
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && top && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };
    // A subagent's tab under its Claude: a spinner while it works, a done dot once its tab says ✓.
    const watcherRow = (w) => {
      const running = !(w.tab.name ?? "").startsWith("✓ ");
      const name = (w.tab.name || "Subagent").replace(/^[↳✓] /, "");
      const pic = image("icons/claude.svg").w(14).h(14).flex_none();
      return h_flex()
        .id(`watch-${w.tab.id}`)
        .pl(39)
        .pr(8)
        .rounded(8)
        .h(26)
        .flex_none()
        .items_center()
        .text_size(12.5)
        .when(Boolean(w.tab.active), (el) => el.bg(t.raised))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click(() => run("tab.select", { id: w.tab.id }))
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: w.tab.id, space: w.space } } });
        })
        .child(div().self_start().mt(-4).w(9).h(17).mr(4).flex_none().border_l(1.5).border_b(1.5).rounded_bl(6).border_color(t.input))
        .when(Boolean(pic), (el) => el.child(div().mr(8).child(pic)))
        .child(div().flex_1().truncate().text_color(w.tab.active ? t.foreground : t.muted).child(name))
        .child(this.status(t, { status: running ? "working" : "done" }, true));
    };
    // A tab with no agent: its lead terminal, clicking selects the tab.
    const plainRow = (g) => {
      const lead = leads.get(g.tab.id);
      const pic = icon(lead?.program, 16, t.foreground);
      const name = g.tab.named ? g.tab.name : clean(lead?.title) || lead?.program?.name || "Terminal";
      return h_flex()
        .id(`plain-${g.tab.id}`)
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: g.tab.id, space: g.space } } });
        })
        .px(8)
        .h(30)
        .flex_none()
        .rounded(8)
        .items_center()
        .gap(9)
        .when(Boolean(g.tab.active), (el) => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click(() => run("tab.select", { id: g.tab.id }))
        .when(Boolean(pic), (el) => el.child(pic))
        .child(div().flex_1().min_w(0).truncate().text_color(g.tab.active ? t.foreground : t.muted).child(name));
    };
    const body = (g) => g.tabs
      ? g.tabs.flatMap((e) => (e.members.length ? e.members.flatMap(withKids) : [plainRow(e)]))
      : g.members.length === 0 && g.tab ? [plainRow(g)] : g.members.flatMap(withKids);
    const rows = collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : body(g))]);

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .when(!collapsed, (el) =>
        el.child(
          h_flex()
            .px(16)
            .h(41)
            .pt(14)
            .pb(5)
            .flex_none()
            .items_center()
            .justify_between()
            .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Tabs"))
            .child(h_flex().gap(8).items_center()
              .child(div()
                .id("tab-new")
                .text_size(15)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .tooltip("New tab")
                .on_click(() => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))
                .child("+"))
              .child(
              div()
                .id("ag-sort")
                .text_size(11)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(() => openOverlay({ mod: "agents-tabs", kind: "popup", width: 250, height: 270, props: { sortMenu: true } }))
                .tooltip(`Sort agents: ${sort.label}`)
                .child(svg(`mods/workspace-chrome/${sort.icon}.svg`).size(14)),
            )),
        ),
      )
      .when(list.length === 0 && groups.length === 0 && !collapsed, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always").children(rows))
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(28)
            .items_center()
            .justify_center()
            .child(
              div()
                .id("collapse")
                .text_size(13)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }
}
