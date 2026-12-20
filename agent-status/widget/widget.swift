// Agent Status widget: the same agents as the floating panel, on the desktop or in
// Notification Center. The Agent Status app writes the list to
// ~/Library/Application Support/AgentStatus/status.json; this reads it.
// Click a row (medium/large) or the widget (small) to jump to that agent in Herdr.

import WidgetKit
import SwiftUI
import AppKit

struct WAgent: Codable, Identifiable {
    let id: String
    let tab: String
    let space: String
    var folder: String? = nil   // project folder (git root), for grouping
    let status: String
    let since: Double
    let girl: Int
    let subsRunning: Int
    let subsTotal: Int
}
struct WStatus: Codable {
    let updated: Double
    let anime: Bool
    let offline: Bool
    let agents: [WAgent]
}

/// The real home folder: inside the sandbox NSHomeDirectory() is the container.
func realHome() -> String {
    if let pw = getpwuid(getuid()), let dir = pw.pointee.pw_dir { return String(cString: dir) }
    return NSHomeDirectory()
}

func load() -> WStatus? {
    let url = URL(fileURLWithPath: realHome() + "/Library/Application Support/AgentStatus/status.json")
    guard let d = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(WStatus.self, from: d)
}

struct Entry: TimelineEntry {
    let date: Date
    let status: WStatus?
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: Date(), status: sample) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Entry(date: Date(), status: context.isPreview ? (load() ?? sample) : load()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        // The app asks for a reload whenever an agent changes; this is the fallback.
        let now = Date()
        completion(Timeline(entries: [Entry(date: now, status: load())],
                            policy: .after(now.addingTimeInterval(60))))
    }
    var sample: WStatus {
        WStatus(updated: Date().timeIntervalSince1970, anime: true, offline: false, agents: [
            WAgent(id: "t1", tab: "BCN-4654", space: "HQ-claude", folder: "/x/hq", status: "working", since: Date().timeIntervalSince1970 - 600, girl: 0, subsRunning: 2, subsTotal: 3),
            WAgent(id: "t2", tab: "BCN-4256", space: "HQ-claude", folder: "/x/hq", status: "blocked", since: Date().timeIntervalSince1970 - 120, girl: 5, subsRunning: 0, subsTotal: 0),
            WAgent(id: "t3", tab: "Herdr desktop", space: "Desktop", folder: "/x/Desktop", status: "done", since: Date().timeIntervalSince1970 - 3000, girl: 9, subsRunning: 0, subsTotal: 0),
        ])
    }
}

// MARK: - Look (matches the floating panel)

func color(_ s: String, anime: Bool = false) -> Color {
    switch s {
    case "blocked", "error": return anime ? Color(red: 1, green: 0.62, blue: 0.75) : Color(red: 0.94, green: 0.27, blue: 0.27)
    case "working": return Color(red: 0.96, green: 0.77, blue: 0.26)
    case "done": return Color(red: 0.53, green: 0.94, blue: 0.67)
    default: return Color.gray.opacity(0.7)
    }
}
func label(_ s: String) -> String {
    switch s {
    case "blocked", "error": return "Needs you"
    case "working": return "Working"
    case "done": return "Done"
    default: return "Idle"
    }
}
func ago(_ t: Double, _ now: Date) -> String {
    let m = Int((now.timeIntervalSince1970 - t) / 60)
    if m < 1 { return "<1m" }
    if m < 60 { return "\(m)m" }
    return m / 60 < 24 ? "\(m / 60)h" : "\(m / 1440)d"
}
func chibi(_ girl: Int, _ status: String, head: Bool) -> NSImage? {
    let s = ["idle", "working", "blocked", "done", "error"].contains(status) ? status : "idle"
    guard let dir = Bundle.main.resourcePath else { return nil }
    return NSImage(contentsOfFile: "\(dir)/chibi/\(girl)-\(s)-\(head ? "head" : "bust").svg")
}
func focusURL(_ a: WAgent) -> URL { URL(string: "agentstatus://focus/\(a.id)")! }

struct Face: View {
    let a: WAgent
    let anime: Bool
    var size: CGFloat
    var head = false
    var body: some View {
        if anime, let im = chibi(a.girl, a.status, head: head) {
            ZStack {
                Circle().fill(Color(red: 0.04, green: 0.08, blue: 0.16).opacity(0.35))
                Image(nsImage: im).resizable().frame(width: size - 3, height: size - 3).clipShape(Circle())
                if a.status != "idle" && a.status != "done" {
                    Circle().stroke(color(a.status, anime: true), lineWidth: head ? 1.5 : 2).padding(-1)
                }
            }.frame(width: size, height: size)
        } else {
            Circle().fill(color(a.status)).frame(width: 8, height: 8).frame(width: anime ? size : 10)
        }
    }
}

struct Counts: View {
    let agents: [WAgent]
    let anime: Bool
    var body: some View {
        HStack(spacing: 7) {
            ForEach(["blocked", "working", "done"], id: \.self) { s in
                let n = agents.filter { s == "blocked" ? ($0.status == "blocked" || $0.status == "error") : $0.status == s }.count
                if n > 0 {
                    HStack(spacing: 3) { Circle().fill(color(s, anime: anime)).frame(width: 6, height: 6); Text("\(n)").font(.system(size: 11, weight: .semibold)) }
                }
            }
        }
    }
}

struct Row: View {
    let a: WAgent
    let anime: Bool
    let now: Date
    var body: some View {
        Link(destination: focusURL(a)) {
            HStack(spacing: 8) {
                Face(a: a, anime: anime, size: 26)
                VStack(alignment: .leading, spacing: 0) {
                    Text(a.tab).font(.system(size: 12, weight: .medium)).lineLimit(1)
                    Text(a.subsTotal > 0 ? "\(a.space) · \(a.subsRunning > 0 ? "\(a.subsRunning)/\(a.subsTotal) subagents" : "\(a.subsTotal) subagents done")" : a.space)
                        .font(.system(size: 10)).foregroundColor(.secondary).lineLimit(1)
                }
                Spacer(minLength: 4)
                VStack(alignment: .trailing, spacing: 0) {
                    Text(label(a.status)).font(.system(size: 10, weight: .semibold)).foregroundColor(color(a.status, anime: anime))
                    Text(ago(a.since, now)).font(.system(size: 9.5)).foregroundColor(.secondary)
                }
            }
        }
    }
}

struct Group {
    let path: String
    let name: String
    var agents: [WAgent]
    var total: Int
}

/// Agents by project folder, keeping the list's order (most urgent first).
func folderGroups(_ agents: [WAgent]) -> [Group] {
    var out: [Group] = []
    for a in agents {
        let path = a.folder ?? ""
        if let i = out.firstIndex(where: { $0.path == path }) { out[i].agents.append(a); out[i].total += 1 }
        else { out.append(Group(path: path, name: folderName(path, all: agents), agents: [a], total: 1)) }
    }
    return out
}

/// The folder's last part, as the Herdr sidebar shows it: "~" for home, and parent/name
/// when two folders share a name.
func folderName(_ path: String, all: [WAgent]) -> String {
    if path.isEmpty { return "Other" }
    if path == realHome() { return "~" }
    let url = URL(fileURLWithPath: path)
    let base = url.lastPathComponent
    let clash = Set(all.compactMap(\.folder)).contains { $0 != path && URL(fileURLWithPath: $0).lastPathComponent == base }
    return clash ? url.deletingLastPathComponent().lastPathComponent + "/" + base : base
}

/// As many headings and rows as fit in `lines`; a folder that only partly fits is cut short.
func fit(_ groups: [Group], lines: Int) -> [Group] {
    var left = lines, out: [Group] = []
    for var g in groups {
        guard left >= 2 else { break }
        let rows = min(g.agents.count, left - 1)
        g.agents = Array(g.agents.prefix(rows))
        out.append(g)
        left -= rows + 1
    }
    return out
}

/// One agent in a folder: compact, so a few folders fit.
struct Line: View {
    let a: WAgent
    let anime: Bool
    let now: Date
    var body: some View {
        Link(destination: focusURL(a)) {
            HStack(spacing: 7) {
                Face(a: a, anime: anime, size: 20, head: true)
                Text(a.tab).font(.system(size: 11.5, weight: .medium)).lineLimit(1)
                if a.subsTotal > 0 {
                    Text(a.subsRunning > 0 ? "\(a.subsRunning)/\(a.subsTotal)" : "\(a.subsTotal)✓")
                        .font(.system(size: 9.5, weight: .semibold)).foregroundColor(color(a.subsRunning > 0 ? "working" : "done"))
                }
                Spacer(minLength: 4)
                Text(label(a.status)).font(.system(size: 10, weight: .semibold)).foregroundColor(color(a.status, anime: anime))
                Text(ago(a.since, now)).font(.system(size: 9.5)).foregroundColor(.secondary).frame(minWidth: 22, alignment: .trailing)
            }
            .frame(height: 21)
        }
    }
}

struct WidgetView: View {
    @Environment(\.widgetFamily) var realFamily
    let entry: Entry
    var forced: WidgetFamily? = nil   // for rendering previews outside WidgetKit
    var family: WidgetFamily { forced ?? realFamily }
    var body: some View {
        let st = entry.status
        let agents = st?.agents ?? []
        let anime = st?.anime ?? true
        VStack(alignment: .leading, spacing: family == .systemSmall ? 8 : 5) {
            HStack {
                Text("Agents").font(.system(size: 13, weight: .bold))
                Spacer()
                Counts(agents: agents, anime: anime)
            }
            if st == nil {
                Text("Open Agent Status").font(.system(size: 11)).foregroundColor(.secondary)
            } else if st!.offline {
                Text("Herdr isn't running").font(.system(size: 11)).foregroundColor(.secondary)
            } else if agents.isEmpty {
                Text("No agents running").font(.system(size: 11)).foregroundColor(.secondary)
            } else if family == .systemSmall {
                small(agents, anime)
            } else {
                grouped(agents, anime, lines: family == .systemLarge ? 13 : 5)
            }
            Spacer(minLength: 0)
        }
        .widgetURL(agents.first.map(focusURL))
        .containerBackground(for: .widget) { Color(red: 0.11, green: 0.1, blue: 0.14) }
        .environment(\.colorScheme, .dark)
    }

    /// Medium and large: agents under their project folder, folders in order of their most
    /// urgent agent. `lines` is how many headings and rows fit; the rest becomes "+N more".
    @ViewBuilder func grouped(_ agents: [WAgent], _ anime: Bool, lines: Int) -> some View {
        let groups = folderGroups(agents)
        let shown = fit(groups, lines: lines)
        let hidden = agents.count - shown.reduce(0) { $0 + $1.agents.count }
        VStack(alignment: .leading, spacing: 2) {
            ForEach(shown, id: \.path) { g in
                HStack(spacing: 4) {
                    Image(systemName: "folder.fill").font(.system(size: 8.5))
                    Text(g.name).font(.system(size: 10, weight: .semibold)).lineLimit(1)
                    Text("\(g.total)").font(.system(size: 9.5)).foregroundColor(.secondary.opacity(0.7))
                }
                .foregroundColor(.secondary)
                .padding(.top, g.path == shown.first?.path ? 0 : 3)
                ForEach(g.agents) { a in Line(a: a, anime: anime, now: entry.date) }
            }
            if hidden > 0 {
                Text("+\(hidden) more").font(.system(size: 10)).foregroundColor(.secondary).padding(.top, 2)
            }
        }
    }

    /// Small: the most urgent agent big, the rest as heads underneath.
    @ViewBuilder func small(_ agents: [WAgent], _ anime: Bool) -> some View {
        let top = agents[0]
        HStack(spacing: 8) {
            Face(a: top, anime: anime, size: 40)
            VStack(alignment: .leading, spacing: 1) {
                Text(top.tab).font(.system(size: 12, weight: .semibold)).lineLimit(2)
                Text(label(top.status)).font(.system(size: 10.5, weight: .semibold)).foregroundColor(color(top.status, anime: anime))
            }
        }
        if agents.count > 1 {
            HStack(spacing: anime ? -4 : 5) {
                ForEach(agents.dropFirst().prefix(5)) { a in Face(a: a, anime: anime, size: 22, head: true) }
                if agents.count > 6 { Text("+\(agents.count - 6)").font(.system(size: 10, weight: .semibold)).foregroundColor(.secondary).padding(.leading, 6) }
            }
        }
    }
}

struct AgentStatusWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AgentStatus", provider: Provider()) { WidgetView(entry: $0) }
            .configurationDisplayName("Agent Status")
            .description("Your Herdr agents: who's working, who's done, who needs you.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct AgentStatusWidgets: WidgetBundle {
    var body: some Widget { AgentStatusWidget() }
}
