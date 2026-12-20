// Agent Status: a small floating panel, above every app and on every desktop,
// showing each Herdr agent's status. Click a row to jump to that agent in Herdr.
// Right-click the header to collapse it, switch looks, or quit.
// Anime look (the "herdr anime corner" idea board, ideas A and D): each agent gets one of
// ten chibi girls, picked at random and kept, who acts out its status. The sparkle button
// in the header switches back to the plain dots.

import AppKit
import SwiftUI
import WidgetKit

let home = NSHomeDirectory()
let hcPath = home + "/.local/bin/hc"
let herdrPath = home + "/.local/bin/herdr-app"
let herdrApp = home + "/Applications/Herdr.app"
let widgetFile = home + "/Library/Application Support/AgentStatus/status.json"

// MARK: - Data

/// One Claude Code subagent, from the subagent-tab hook's state files.
struct Sub: Identifiable, Equatable {
    let id: String
    let title: String
    let running: Bool
}

let subState = home + "/.claude/hooks/herdr-subagent-tabs/state"

/// Subagents by the terminal of the agent that started them, oldest first. Finished ones
/// stay (as done boxes) while their parent is still working, so a batch fills in as it ends.
func readSubs(working: Set<String>, now: Date) -> [String: [Sub]] {
    let fm = FileManager.default
    guard let names = try? fm.contentsOfDirectory(atPath: subState) else { return [:] }
    var found: [(parent: String, started: Double, sub: Sub)] = []
    for name in names where name.hasSuffix(".sub") {
        guard let data = fm.contents(atPath: subState + "/" + name),
              let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let parent = o["parent"] as? String else { continue }
        let started = (o["started"] as? Double) ?? 0
        let finished = o["finished"] != nil
        // A subagent that never reported finishing within 3 hours is gone.
        if !finished && now.timeIntervalSince1970 - started > 3 * 3600 { continue }
        if finished && !working.contains(parent) { continue }
        var title = (o["type"] as? String) ?? "subagent"
        if let path = o["path"] as? String,
           let m = fm.contents(atPath: String(path.dropLast(".jsonl".count)) + ".meta.json"),
           let meta = try? JSONSerialization.jsonObject(with: m) as? [String: Any],
           let d = meta["description"] as? String, !d.isEmpty { title = d }
        let id = String(name.dropLast(".sub".count))
        found.append((parent, started, Sub(id: id, title: title, running: !finished)))
    }
    var out: [String: [Sub]] = [:]
    for f in found.sorted(by: { $0.started < $1.started }) { out[f.parent, default: []].append(f.sub) }
    return out
}

struct Agent: Identifiable, Equatable {
    let id: String      // terminal address, e.g. t16
    let app: String     // claude-code, codex, ...
    let status: String  // blocked, working, done, idle
    let space: String
    var folder = ""     // its project folder: the git root of where it works, else that folder
    let tab: String
    let since: Date
    var subs: [Sub] = []
    var unseen = false  // finished, and you haven't looked at it in Herdr yet
    var girl = 0        // which chibi plays this agent in the anime look
}

// MARK: - Cast

let girlNames = ["Sakura", "Neko", "Aoi", "Hoshi", "Kaede", "Kitsu", "Momo", "Yuki", "Kuma", "Rin"]

/// A random girl per agent, kept across restarts; agents on screen together get different
/// girls while there are enough to go round.
final class Cast {
    private var picks: [String: Int] = (UserDefaults.standard.dictionary(forKey: "cast") as? [String: Int]) ?? [:]
    func assign(_ ids: [String]) -> [String: Int] {
        var changed = false
        for id in ids where picks[id] == nil {
            let taken = Set(ids.compactMap { picks[$0] })
            let free = (0..<girlNames.count).filter { !taken.contains($0) }
            picks[id] = (free.isEmpty ? Array(0..<girlNames.count) : free).randomElement()!
            changed = true
        }
        if changed {
            if picks.count > 200 { picks = picks.filter { ids.contains($0.key) } }
            UserDefaults.standard.set(picks, forKey: "cast")
        }
        return picks
    }
}

/// The girls' pictures: chibi/<girl>-<state>-<bust|head>.svg in the app's Resources,
/// made by chibi-src/gen.js from the idea board's drawings.
var chibiCache: [String: NSImage] = [:]
func chibi(_ girl: Int, _ status: String, head: Bool = false) -> NSImage? {
    let s = ["idle", "working", "blocked", "done", "error"].contains(status) ? status : "idle"
    let key = "\(girl)-\(s)-\(head ? "head" : "bust")"
    if let im = chibiCache[key] { return im }
    guard let dir = Bundle.main.resourcePath,
          let im = NSImage(contentsOfFile: "\(dir)/chibi/\(key).svg") else { return nil }
    chibiCache[key] = im
    return im
}

/// Claude Code keeps reporting "working" while a background shell runs after its turn
/// ended; its Stop hook leaves a marker per terminal here, and working + marker means done.
func readTurnOver() -> Set<String> {
    let dir = NSHomeDirectory() + "/.claude/hooks/herdr-turn-state/over"
    return Set((try? FileManager.default.contentsOfDirectory(atPath: dir)) ?? [])
}

/// Herdr keeps, per terminal, whether you've seen its latest attention (done/blocked) in view.json.
func readUnseen() -> Set<String> {
    let url = URL(fileURLWithPath: NSHomeDirectory() + "/.config/herdr-app/view.json")
    guard let d = try? Data(contentsOf: url),
          let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
          let att = o["attention"] as? [String: [String: Any]] else { return [] }
    return Set(att.compactMap { k, v in (v["seen"] as? Bool) == false ? k : nil })
}

let rank = ["blocked": 0, "error": 0, "working": 1, "done": 2, "idle": 3]

final class Store: ObservableObject {
    @Published var agents: [Agent] = []
    @Published var offline = false
    private var seen: [String: (status: String, at: Date)] = [:]
    private let cast = Cast()

    init() {
        refresh()
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.refresh() }
    }

    func refresh() {
        DispatchQueue.global(qos: .utility).async {
            guard let data = run(hcPath, ["ls", "--json"]),
                  let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let terms = obj["terminals"] as? [[String: Any]] else {
                DispatchQueue.main.async { self.offline = true; self.agents = []; self.publish([], offline: true) }
                return
            }
            let now = Date()
            let over = readTurnOver()
            var list: [Agent] = []
            for t in terms {
                guard (t["state"] as? String) == "live",
                      var status = t["status"] as? String,
                      let addr = t["address"] as? String else { continue }
                if status == "working" && over.contains(addr) { status = "done" }
                let parts = ((t["where"] as? String) ?? "").components(separatedBy: " / ")
                let space = parts.first ?? ""
                let tab = parts.count > 1 ? parts.dropFirst().joined(separator: " / ") : addr
                DispatchQueue.main.sync {
                    if self.seen[addr]?.status != status { self.seen[addr] = (status, now) }
                }
                let since = DispatchQueue.main.sync { self.seen[addr]?.at ?? now }
                var a = Agent(id: addr, app: (t["agent"] as? String) ?? "", status: status,
                              space: space, tab: tab, since: since)
                a.folder = self.projectFolder(self.liveFolder(addr, fallback: (t["cwd"] as? String) ?? ""))
                list.append(a)
            }
            let working = Set(list.filter { $0.status == "working" }.map(\.id))
            let subs = readSubs(working: working, now: now)
            let unseen = readUnseen()
            let picks = DispatchQueue.main.sync { self.cast.assign(list.map(\.id)) }
            for i in list.indices {
                list[i].subs = subs[list[i].id] ?? []
                list[i].girl = picks[list[i].id] ?? 0
                list[i].unseen = list[i].status == "done" && unseen.contains(list[i].id)
            }
            list.sort { (rank[$0.status] ?? 9, $0.since) < (rank[$1.status] ?? 9, $1.since) }
            DispatchQueue.main.async {
                self.offline = false
                if self.agents != list { self.agents = list }
                self.publish(list, offline: false)
            }
        }
    }

    /// Hands the list to the desktop widget: it reads widgetFile, and is asked to redraw
    /// only when something it shows changed (widget redraws are rationed by macOS).
    private var lastPublished = ""
    func publish(_ list: [Agent], offline: Bool) {
        let anime = UserDefaults.standard.object(forKey: "anime") as? Bool ?? true
        let rows: [[String: Any]] = list.map { a in
            ["id": a.id, "tab": a.tab, "space": a.space, "folder": a.folder, "status": a.status,
             "since": a.since.timeIntervalSince1970.rounded(), "girl": a.girl,
             "subsRunning": a.subs.filter(\.running).count, "subsTotal": a.subs.count]
        }
        let key = "\(anime)|\(offline)|" + rows.map { r in
            ["id", "tab", "space", "folder", "status", "since", "girl", "subsRunning", "subsTotal"].map { "\(r[$0]!)" }.joined(separator: ",")
        }.joined(separator: ";")
        guard key != lastPublished else { return }
        lastPublished = key
        let obj: [String: Any] = ["updated": Date().timeIntervalSince1970, "anime": anime, "offline": offline, "agents": rows]
        guard let data = try? JSONSerialization.data(withJSONObject: obj) else { return }
        try? FileManager.default.createDirectory(atPath: (widgetFile as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
        try? data.write(to: URL(fileURLWithPath: widgetFile), options: .atomic)
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// Where the agent's program works now (hc ls only has its shell's folder), asked
    /// of hc get at most every 15 seconds per agent.
    private var live: [String: (cwd: String, at: Date)] = [:]
    func liveFolder(_ addr: String, fallback: String) -> String {
        rootsLock.lock(); let known = live[addr]; rootsLock.unlock()
        if let known, Date().timeIntervalSince(known.at) < 15 { return known.cwd }
        var cwd = fallback
        if let d = run(hcPath, ["get", addr, "--json"]),
           let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
            cwd = ((o["foreground"] as? [String: Any])?["cwd"] as? String) ?? (o["cwd"] as? String) ?? fallback
        }
        rootsLock.lock(); live[addr] = (cwd, Date()); rootsLock.unlock()
        return cwd
    }

    /// The git root of a folder, else the folder itself. Asked through Herdr (hc exec): it
    /// already may read Desktop and Documents, where this app would need macOS's permission
    /// and git would hang waiting for it. Looked up once per folder, in the background;
    /// until the answer comes, the folder stands for itself.
    private var roots: [String: String] = [:]
    private var asking: Set<String> = []
    private let rootsLock = NSLock()
    func projectFolder(_ cwd: String) -> String {
        guard !cwd.isEmpty else { return "" }
        rootsLock.lock(); defer { rootsLock.unlock() }
        if let known = roots[cwd] { return known }
        if !asking.contains(cwd) {
            asking.insert(cwd)
            DispatchQueue.global(qos: .utility).async {
                var root = cwd
                if let d = run(hcPath, ["exec", "git", "-C", cwd, "rev-parse", "--show-toplevel"]),
                   let r = String(data: d, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines), !r.isEmpty { root = r }
                self.rootsLock.lock(); self.roots[cwd] = root; self.asking.remove(cwd); self.rootsLock.unlock()
            }
        }
        return cwd
    }

    func focus(_ a: Agent) { focus(id: a.id) }
    func focus(id: String) {
        DispatchQueue.global().async {
            _ = run(herdrPath, ["do", "agent.focus", "{\"terminal\":\"\(id)\"}"])
            _ = run("/usr/bin/open", ["-a", herdrApp])
        }
    }
}

@discardableResult
func run(_ path: String, _ args: [String]) -> Data? {
    let p = Process()
    p.executableURL = URL(fileURLWithPath: path)
    p.arguments = args
    let out = Pipe()
    p.standardOutput = out
    p.standardError = Pipe()
    do { try p.run() } catch { return nil }
    let data = out.fileHandleForReading.readDataToEndOfFile()
    p.waitUntilExit()
    return p.terminationStatus == 0 ? data : nil
}

// MARK: - Look

func color(_ status: String) -> Color {
    switch status {
    case "blocked", "error": return Color(red: 0.94, green: 0.27, blue: 0.27)
    case "working": return Color(red: 0.96, green: 0.77, blue: 0.26)
    case "done": return Color(red: 0.53, green: 0.94, blue: 0.67)
    default: return Color.gray.opacity(0.7)
    }
}

func label(_ status: String) -> String {
    switch status {
    case "blocked", "error": return "Needs you"
    case "working": return "Working"
    case "done": return "Done"
    default: return "Idle"
    }
}

func ago(_ d: Date, _ now: Date) -> String {
    let m = Int(now.timeIntervalSince(d) / 60)
    if m < 1 { return "<1m" }
    if m < 60 { return "\(m)m" }
    let h = m / 60
    return h < 24 ? "\(h)h" : "\(h / 24)d"
}

struct Dot: View {
    let status: String
    @State private var dim = false
    var body: some View {
        Circle().fill(color(status)).frame(width: 8, height: 8)
            .opacity(status == "working" && dim ? 0.25 : 1)
            .onAppear {
                guard status == "working" else { return }
                withAnimation(.easeInOut(duration: 0.6).repeatForever(autoreverses: true)) { dim = true }
            }
    }
}

let pink = Color(red: 1, green: 0.62, blue: 0.75)

/// How the girl moves for each status, from the idea board: a slow bob while idle, a quick
/// bob while working, hops when she needs you or is done, a shake on errors.
func motion(_ status: String, _ t: Double) -> CGSize {
    switch status {
    case "working": return CGSize(width: 0, height: -1.2 * pow(sin(.pi * t / 0.45), 2))
    case "blocked": return CGSize(width: 0, height: -3.5 * max(0, sin(2 * .pi * t / 0.8)))
    case "done": return CGSize(width: 0, height: -2 * max(0, sin(2 * .pi * t / 1.4)))
    case "error": return CGSize(width: 1.2 * sin(2 * .pi * t / 0.25), height: 0)
    default: return CGSize(width: 0, height: -1 * pow(sin(.pi * t / 3), 2))
    }
}

/// A: the agent's girl in a round frame. A yellow arc spins around her while she works;
/// a pink ring pulses when she needs you.
struct Avatar: View {
    let girl: Int
    let status: String
    var size: CGFloat = 34
    var head = false
    var body: some View {
        TimelineView(.periodic(from: .now, by: 1.0 / 20)) { tl in
            let t = tl.date.timeIntervalSinceReferenceDate
            ZStack {
                Circle().fill(Color(red: 0.04, green: 0.08, blue: 0.16).opacity(0.35))
                if let im = chibi(girl, status, head: head) {
                    Image(nsImage: im).resizable().interpolation(.high)
                        .frame(width: size - 3, height: size - 3)
                        .offset(motion(status, t))
                        .clipShape(Circle())
                }
                if status == "working" {
                    Circle().trim(from: 0, to: 0.25)
                        .stroke(color("working"), style: StrokeStyle(lineWidth: head ? 1.5 : 2, lineCap: .round))
                        .rotationEffect(.degrees(t.truncatingRemainder(dividingBy: 1.1) / 1.1 * 360))
                        .padding(-2)
                } else if status == "blocked" || status == "error" {
                    Circle().stroke(pink, lineWidth: head ? 1.5 : 2).padding(-1)
                        .opacity(0.72 + 0.28 * cos(2 * .pi * t / 0.9))
                }
            }
            .frame(width: size, height: size)
            .opacity(head && status == "done" ? 0.7 : 1)
        }
        .help(girlNames[girl % girlNames.count])
    }
}

/// D: the collapsed window's row of tiny heads, one per agent.
struct Heads: View {
    let agents: [Agent]
    var onClick: () -> Void = {}
    var limit = 4
    var body: some View {
        // Overlapping, like an avatar stack, so a few fit beside the title and the counts.
        HStack(spacing: -4) {
            ForEach(agents.prefix(limit)) { a in
                // Click expands, drag moves the window, hover names the tab.
                Avatar(girl: a.girl, status: a.status, size: 19, head: true)
                    .allowsHitTesting(false)
                    .overlay(DragArea(tip: "\(a.tab) · \(label(a.status))", onClick: onClick))
            }
            if agents.count > limit {
                Text("+\(agents.count - limit)").font(.system(size: 10, weight: .semibold)).foregroundColor(.secondary)
                    .fixedSize().padding(.leading, 7)
            }
        }
    }
}

/// Lays its children out left to right, starting a new line when the next one won't fit.
struct Flow: Layout {
    var spacing: CGFloat = 3
    /// The panel sizes itself to its contents, so it asks with no width at all: wrap at this then.
    var maxWidth: CGFloat = 150
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = min(proposal.width ?? maxWidth, maxWidth)
        var x: CGFloat = 0, y: CGFloat = 0, line: CGFloat = 0, widest: CGFloat = 0
        for v in subviews {
            let sz = v.sizeThatFits(.unspecified)
            if x > 0 && x + sz.width > width { x = 0; y += line + spacing; line = 0 }
            x += sz.width + spacing; line = max(line, sz.height); widest = max(widest, x - spacing)
        }
        return CGSize(width: min(widest, width), height: y + line)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, line: CGFloat = 0
        for v in subviews {
            let sz = v.sizeThatFits(.unspecified)
            if x > bounds.minX && x + sz.width > bounds.minX + min(bounds.width, maxWidth) + 0.5 { x = bounds.minX; y += line + spacing; line = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(sz))
            x += sz.width + spacing; line = max(line, sz.height)
        }
    }
}

/// One small box per subagent, wrapping onto as many lines as it takes, with a count under them.
struct SubBoxes: View {
    let subs: [Sub]
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Flow(spacing: 3) {
                ForEach(subs) { s in SubBox(sub: s).id("\(s.id)-\(s.running)") }
            }
            let running = subs.filter(\.running).count
            Text(running > 0 ? "\(running) of \(subs.count) running" : "\(subs.count) done")
                .font(.system(size: 9.5)).foregroundColor(.secondary)
        }
    }
}

struct SubBox: View {
    let sub: Sub
    @State private var dim = false
    var body: some View {
        RoundedRectangle(cornerRadius: 2)
            .fill(sub.running ? color("working") : color("done"))
            .frame(width: 9, height: 9)
            .opacity(sub.running && dim ? 0.35 : 1)
            .help(sub.title + (sub.running ? " (running)" : " (done)"))
            .onAppear {
                guard sub.running else { return }
                withAnimation(.easeInOut(duration: 0.6).repeatForever(autoreverses: true)) { dim = true }
            }
    }
}

struct Row: View {
    let agent: Agent
    let now: Date
    let anime: Bool
    let onTap: () -> Void
    @State private var hover = false
    var body: some View {
        HStack(spacing: 9) {
            if anime { Avatar(girl: agent.girl, status: agent.status) }
            else { Dot(status: agent.status).id(agent.status) }
            VStack(alignment: .leading, spacing: 1) {
                Text(agent.tab).font(.system(size: 12.5, weight: .medium)).lineLimit(1).truncationMode(.tail)
                Text(agent.space).font(.system(size: 10.5)).foregroundColor(.secondary).lineLimit(1)
                if !agent.subs.isEmpty { SubBoxes(subs: agent.subs).padding(.top, 3) }
            }
            Spacer(minLength: 6)
            VStack(alignment: .trailing, spacing: 1) {
                Text(label(agent.status)).font(.system(size: 10.5, weight: .semibold))
                    .foregroundColor(anime && rank[agent.status] == 0 ? pink : color(agent.status))
                Text(ago(agent.since, now)).font(.system(size: 10)).foregroundColor(.secondary)
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 6)
        .background(RoundedRectangle(cornerRadius: 7).fill(Color.white.opacity(hover ? 0.08 : 0)))
        .overlay(RoundedRectangle(cornerRadius: 7)
            .strokeBorder(color("done"), lineWidth: 1.5)
            .opacity(agent.unseen ? 1 : 0)
            .animation(.easeOut(duration: 1.2), value: agent.unseen))
        .contentShape(Rectangle())
        .onHover { hover = $0 }
        .onTapGesture(perform: onTap)
        .help("Open \(agent.tab) in Herdr")
    }
}

/// The header: click it to expand or collapse the panel, drag it to move the window
/// (the rest of the panel is for clicking rows).
struct DragArea: NSViewRepresentable {
    var tip: String? = nil
    var onClick: () -> Void = {}
    final class V: NSView {
        var onClick: () -> Void = {}
        override func mouseDown(with e: NSEvent) {
            guard let w = window else { return }
            let start = NSEvent.mouseLocation
            // Wait for the button to come up (a click) or the mouse to move a few points (a drag).
            while let next = w.nextEvent(matching: [.leftMouseUp, .leftMouseDragged]) {
                if next.type == .leftMouseUp { onClick(); return }
                let p = NSEvent.mouseLocation
                if hypot(p.x - start.x, p.y - start.y) > 3 { w.performDrag(with: next); return }
            }
        }
    }
    func makeNSView(context: Context) -> NSView { let v = V(); v.onClick = onClick; v.toolTip = tip; return v }
    func updateNSView(_ v: NSView, context: Context) { (v as? V)?.onClick = onClick; v.toolTip = tip }
}

struct Blur: NSViewRepresentable {
    func makeNSView(context: Context) -> NSVisualEffectView {
        let v = NSVisualEffectView()
        v.material = .hudWindow
        v.blendingMode = .behindWindow
        v.state = .active
        return v
    }
    func updateNSView(_ v: NSVisualEffectView, context: Context) {}
}

struct PanelView: View {
    @ObservedObject var store: Store
    @AppStorage("collapsed") private var collapsed = false
    @AppStorage("anime") private var anime = true
    @State private var now = Date()
    let tick = Timer.publish(every: 30, on: .main, in: .common).autoconnect()

    var counts: [(String, Int)] {
        ["blocked", "working", "done", "idle"].compactMap { s in
            let n = store.agents.filter { s == "blocked" ? rank[$0.status] == 0 : $0.status == s }.count
            return n > 0 ? (s, n) : nil
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ZStack {
                DragArea { collapsed.toggle() }
                HStack(spacing: 8) {
                    Text("Agents").font(.system(size: 12, weight: .bold)).fixedSize()
                        .allowsHitTesting(false)
                    if anime && collapsed && !store.agents.isEmpty {
                        // Clicking a head expands the panel; dragging one moves the window.
                        // Room for 4 heads beside two counts; one fewer per extra count.
                        Heads(agents: store.agents, onClick: { collapsed = false },
                              limit: max(2, 6 - counts.count))
                    }
                    Spacer(minLength: 4)
                    ForEach(counts, id: \.0) { s, n in
                        HStack(spacing: 4) { Circle().fill(color(s)).frame(width: 6, height: 6); Text("\(n)").font(.system(size: 11, weight: .semibold)) }.fixedSize()
                    }
                    Image(systemName: anime ? "sparkles" : "circle.grid.2x1.fill")
                        .font(.system(size: 10.5, weight: .semibold))
                        .foregroundColor(anime ? pink : .secondary)
                        .frame(width: 18, height: 18).contentShape(Rectangle())
                        .onTapGesture { anime.toggle() }
                        .help(anime ? "Switch to plain dots" : "Switch to anime girls")
                    Image(systemName: collapsed ? "chevron.down" : "chevron.up")
                        .font(.system(size: 10, weight: .semibold)).foregroundColor(.secondary)
                        .frame(width: 18, height: 18).contentShape(Rectangle())
                        .onTapGesture { collapsed.toggle() }
                }
                .padding(.horizontal, 12)
                .allowsHitTesting(true)
            }
            .frame(height: 32)
            .contextMenu {
                Button(collapsed ? "Expand" : "Collapse") { collapsed.toggle() }
                Toggle("Anime girls", isOn: $anime)
                Button("Quit Agent Status") { NSApp.terminate(nil) }
            }
            if !collapsed {
                Divider().opacity(0.4)
                VStack(spacing: 0) {
                    if store.offline {
                        Text("Herdr isn't running").font(.system(size: 11.5)).foregroundColor(.secondary).padding(12)
                    } else if store.agents.isEmpty {
                        Text("No agents running").font(.system(size: 11.5)).foregroundColor(.secondary).padding(12)
                    } else {
                        ForEach(store.agents) { a in Row(agent: a, now: now, anime: anime) { store.focus(a) } }
                    }
                }
                .padding(.vertical, 4)
            }
        }
        .frame(width: 290)
        .background(Blur())
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.white.opacity(0.12), lineWidth: 1))
        .onReceive(tick) { now = $0 }
        .onReceive(store.$agents) { _ in now = Date() }
        .colorScheme(.dark)
    }
}

// MARK: - App

final class AppDelegate: NSObject, NSApplicationDelegate {
    var panel: NSPanel!
    let store = Store()

    // The widget's links: agentstatus://focus/<terminal> jumps to that agent in Herdr.
    func applicationWillFinishLaunching(_ n: Notification) {
        NSAppleEventManager.shared().setEventHandler(self, andSelector: #selector(openURL(_:reply:)),
            forEventClass: AEEventClass(kInternetEventClass), andEventID: AEEventID(kAEGetURL))
    }
    @objc func openURL(_ e: NSAppleEventDescriptor, reply: NSAppleEventDescriptor) {
        guard let s = e.paramDescriptor(forKeyword: keyDirectObject)?.stringValue,
              let u = URL(string: s), u.host == "focus", u.pathComponents.count > 1 else { return }
        store.focus(id: u.pathComponents[1])
    }

    func applicationDidFinishLaunching(_ n: Notification) {
        let host = NSHostingController(rootView: PanelView(store: store))
        host.sizingOptions = .preferredContentSize
        panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 290, height: 120),
                        styleMask: [.nonactivatingPanel, .borderless, .fullSizeContentView],
                        backing: .buffered, defer: false)
        panel.contentViewController = host
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.backgroundColor = .clear
        panel.isOpaque = false
        panel.hasShadow = true
        panel.hidesOnDeactivate = false
        panel.alphaValue = 0.95
        if !panel.setFrameUsingName("AgentStatusPanel"), let screen = NSScreen.main {
            let f = screen.visibleFrame
            panel.setFrameTopLeftPoint(NSPoint(x: f.maxX - 310, y: f.maxY - 20))
        }
        panel.setFrameAutosaveName("AgentStatusPanel")
        // Grow and shrink from the top edge, so the panel stays where it was put.
        var top = NSPoint(x: panel.frame.minX, y: panel.frame.maxY)
        var resizing = false
        NotificationCenter.default.addObserver(forName: NSWindow.didResizeNotification, object: panel, queue: .main) { [weak self] _ in
            guard let p = self?.panel, !resizing else { return }
            resizing = true
            p.setFrameTopLeftPoint(top)
            resizing = false
        }
        NotificationCenter.default.addObserver(forName: NSWindow.didMoveNotification, object: panel, queue: .main) { [weak self] _ in
            guard let p = self?.panel, !resizing else { return }
            top = NSPoint(x: p.frame.minX, y: p.frame.maxY)
        }
        // Out of the way while Herdr itself is in front: it shows the same agents.
        let showUnlessHerdr = { [weak self] in
            guard let p = self?.panel else { return }
            if NSWorkspace.shared.frontmostApplication?.bundleIdentifier == "dev.herdr.app" { p.orderOut(nil) }
            else { p.orderFrontRegardless() }
        }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification,
                                                          object: nil, queue: .main) { _ in showUnlessHerdr() }
        showUnlessHerdr()
    }
}

// AgentStatus --snapshot out.png [collapsed] [plain]: render the panel to a picture and quit
// (for checking the look without screen-recording permission).
let argv = CommandLine.arguments
if argv.count >= 3, argv[1] == "--snapshot" {
    UserDefaults.standard.set(argv.contains("collapsed"), forKey: "collapsed")
    UserDefaults.standard.set(!argv.contains("plain"), forKey: "anime")
    let store = Store()
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
        let r = ImageRenderer(content: PanelView(store: store).fixedSize().background(Color(red: 0.13, green: 0.2, blue: 0.3)))
        r.scale = 2
        if let cg = r.cgImage {
            let rep = NSBitmapImageRep(cgImage: cg)
            try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: argv[2]))
        }
        exit(0)
    }
    RunLoop.main.run()
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
