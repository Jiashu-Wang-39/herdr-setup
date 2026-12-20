import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, window, shared, setShared, updates, layout, focused, spaces, panes, exec } from "herdr";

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

// The focused pane's frame says what its agent is doing: yellow flashing while it
// works, red when it's blocked on you or hit an error, green when it finished and
// you haven't reviewed it yet, and otherwise the plain border every pane has.
// "Reviewed" means you came to it after it finished: clicked its tab, or clicked back
// into Herdr while it was showing. Then the green holds a moment and fades out.
const FRAME = {
  flashOn: { width: 2, color: "#f5c542" },
  flashOff: { width: 2, color: "#6b5418" },
  blocked: { width: 2, color: "#ef4444" },
  done: { width: 2, color: "#86efac" },
  none: { width: 1, color: "border" },
};
const TICK_MS = 100;
const FLASH_TICKS = 6; // 600ms per flash
const HOLD_MS = 700, FADE_MS = 1300;

// #rgb, #rrggbb or #rrggbbaa -> [r, g, b, a]; null for anything else.
function rgba(c) {
  let h = /^#([0-9a-f]+)$/i.exec(c ?? "")?.[1];
  if (!h) return null;
  if (h.length === 3 || h.length === 4) h = [...h].map((d) => d + d).join("");
  if (h.length === 6) h += "ff";
  if (h.length !== 8) return null;
  return [0, 2, 4, 6].map((i) => parseInt(h.slice(i, i + 2), 16));
}
// Fades green into the theme's border, transparency included, so it lands on the
// same line every resting pane has instead of passing through black.
function mix(a, b, f) {
  const x = rgba(a), y = rgba(b);
  if (!y) return a + Math.round(255 * (1 - f)).toString(16).padStart(2, "0"); // unknown border: fade out
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, "0")).join("");
}

export default class WorkspaceChrome extends View {
  init(_props, cx) {
    if (props()?.footer) return;
    this.prev = {};             // terminal -> last status seen
    this.unreviewed = new Set(); // finished, not yet looked at
    this.tick = 0;
    this.over = new Set(); // terminals whose Claude Code turn is over (see readOver)
    cx.timer.every(TICK_MS, () => this.paintFrame());
    cx.timer.every(1000, (cx) => this.readOver(cx));
  }
  // Claude Code keeps reporting "working" while a background shell runs after its
  // turn ended; its Stop hook leaves a marker per terminal, and that reads as done.
  readOver(cx) {
    cx.spawn(async () => {
      try {
        const r = await exec("/bin/sh", ["-c", 'ls "$HOME/.claude/hooks/herdr-turn-state/over" 2>/dev/null'], { timeout: 3000 });
        this.over = new Set((r.stdout ?? "").split("\n").filter(Boolean));
      } catch {}
    });
  }
  // Recolors the focus line through layout.set, only when the color has to change.
  paintFrame() {
    const all = panes().map((x) => x.status === "working" && this.over.has(x.terminal) ? { ...x, status: "done" } : x);
    for (const x of all) {
      if (!x.terminal) continue;
      const was = this.prev[x.terminal], st = x.status;
      if (was === "working" && (st === "done" || st === "idle")) this.unreviewed.add(x.terminal);
      if (st === "working" || st == null) this.unreviewed.delete(x.terminal);
      this.prev[x.terminal] = st;
    }
    const p = all.find((x) => x.focused);
    const st = p?.status;
    // Arriving at an unreviewed pane (new tab, or back into the window) reviews it.
    const here = window()?.active && p?.terminal ? p.terminal : null;
    if (here !== this.here) {
      if (here && this.unreviewed.has(here)) {
        this.unreviewed.delete(here);
        this.fade = { terminal: here, at: Date.now() };
      }
      this.here = here;
    }
    if (this.fade && (this.fade.terminal !== p?.terminal || st !== "done" && st !== "idle")) this.fade = null;

    this.tick++;
    let want;
    if (st === "working") want = Math.floor(this.tick / FLASH_TICKS) % 2 ? FRAME.flashOff : FRAME.flashOn;
    else if (st === "blocked" || st === "error") want = FRAME.blocked;
    else if (p?.terminal && this.unreviewed.has(p.terminal)) want = FRAME.done;
    else if (this.fade) {
      const f = Math.min(1, Math.max(0, (Date.now() - this.fade.at - HOLD_MS) / FADE_MS));
      if (f >= 1) { this.fade = null; want = FRAME.none; }
      else want = { width: f < 0.5 ? 2 : 1, color: mix(FRAME.done.color, theme().border, f) };
    } else want = FRAME.none;

    const tree = layout();
    const pane = find(tree, "main")?.content?.pane;
    if (!pane) return; // another layout without this frame
    if (pane.focus?.color === want.color && pane.focus?.width === want.width) return;
    pane.focus = { ...want };
    run("layout.set", { layout: tree });
  }
  // Most recently shown tabs, newest last; back jumps to the newest one that is still open.
  trackTab() {
    const tab = focused()?.tab;
    if (!tab || tab === this.tabHistory?.at(-1)) return;
    this.tabHistory = [...(this.tabHistory ?? []).filter((id) => id !== tab), tab].slice(-50);
  }
  findPreviousTab() {
    const open = new Set(spaces().flatMap((s) => s.tabs.map((t) => t.id)));
    const current = focused()?.tab;
    return (this.tabHistory ?? []).filter((id) => id !== current && open.has(id)).at(-1);
  }
  button(id, label, action) {
    const t = theme();
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  render() {
    const t = theme();
    const collapsed = narrow();
    if (!props()?.footer) this.trackTab();
    if (props()?.footer) {
      const row = (id, icon, label, dim, action) => h_flex().id(id).h(28).px(8).gap(9).items_center().rounded(8)
        .when(collapsed, el => el.relative().w(32).px(0).justify_center().tooltip(label))
        .text_color(dim ? t.dim : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .on_click(action).child(svg(`mods/workspace-chrome-back/${icon}.svg`).size(14))
        .when(!collapsed, el => el.child(label));
      const ready = div().size(6).rounded_full().bg(t.accent);
      return v_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(8).pt(4).pb(8).text_size(13)
        .when(collapsed, el => el.px(0).items_center())
        .child(row("settings", "settings", "Settings", false, () => run("app.settings"))
          .when(Boolean(updates().app.ready), el => el.child(collapsed ? ready.absolute().top(5).right(6) : ready)))
        .child(row("machine", "plus", "Add machine", true, () => run("mod.open", { name: "machine-add" })));
    }
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 14).pr(10).gap(4).items_center().text_size(13.5)
      .when(window()?.platform === "macos" && !window()?.fullscreen && !collapsed, el => el.pl(76))
      .when(!collapsed, el => el.child(h_flex().flex_1().gap(8).items_center().child(image("frame/welcome/herdr.png").size(20).rounded(5)).child(div().font_semibold().text_color(t.foreground).child("Herdr"))))
      .when(!collapsed, el => el.child(this.button("back", svg("mods/workspace-chrome-back/chevron-left.svg").size(15), () => {
        const previous = this.findPreviousTab();
        if (previous) run("tab.select", { id: previous });
      }).when(!this.findPreviousTab(), b => b.text_color(theme().dim))))
      .when(!collapsed, el => el.child(this.button("search", svg("mods/workspace-chrome-back/search.svg").size(15), () => run("mod.open", { name: "picker" }))))
      // On the macOS rail the traffic lights fill the row; the agents list's » unfolds it.
      .when(!(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", svg("mods/workspace-chrome-back/sidebar.svg").size(15), toggleSidebar)));
  }
}
