import SwiftUI
import WidgetKit

/// `/api/widget-summary` on the devbox: sessions waiting or running, and
/// today's plan progress.
struct Summary: Decodable {
  struct Item: Decodable {
    let workspaceId: String
    let workspace: String
    let state: String
  }
  struct Plan: Decodable {
    let date: String
    let done: Int
    let total: Int
  }
  let working: Int
  let waiting: Int
  let items: [Item]
  let plan: Plan?
}

struct SummaryEntry: TimelineEntry {
  let date: Date
  let summary: Summary?
}

func fetchSummary() async -> Summary? {
  guard let url = URL(string: paradevApiUrl + "/api/widget-summary") else { return nil }
  var request = URLRequest(url: url)
  request.timeoutInterval = 10
  if !paradevWidgetToken.isEmpty {
    request.setValue("Bearer \(paradevWidgetToken)", forHTTPHeaderField: "Authorization")
  }
  guard
    let (data, response) = try? await URLSession.shared.data(for: request),
    (response as? HTTPURLResponse)?.statusCode == 200
  else { return nil }
  return try? JSONDecoder().decode(Summary.self, from: data)
}

struct Provider: TimelineProvider {
  func placeholder(in context: Context) -> SummaryEntry {
    SummaryEntry(
      date: .now,
      summary: Summary(
        working: 2, waiting: 1,
        items: [.init(workspaceId: "", workspace: "paradev", state: "waiting")],
        plan: .init(date: "", done: 2, total: 5)))
  }

  func getSnapshot(in context: Context, completion: @escaping (SummaryEntry) -> Void) {
    if context.isPreview {
      completion(placeholder(in: context))
      return
    }
    Task { completion(SummaryEntry(date: .now, summary: await fetchSummary())) }
  }

  /// iOS budgets widget refreshes; asking every 15 minutes is about what it allows.
  func getTimeline(in context: Context, completion: @escaping (Timeline<SummaryEntry>) -> Void) {
    Task {
      let entry = SummaryEntry(date: .now, summary: await fetchSummary())
      completion(Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(15 * 60))))
    }
  }
}

struct ParadevWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let entry: SummaryEntry

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack {
        Text("Paradev").font(.caption.bold())
        Spacer()
        Text(entry.date, style: .time).font(.caption2).foregroundStyle(.secondary)
      }
      if let summary = entry.summary {
        HStack(alignment: .firstTextBaseline, spacing: 14) {
          stat(summary.waiting, "等你", .orange)
          stat(summary.working, "在跑", .green)
        }
        if family != .systemSmall {
          ForEach(Array(summary.items.prefix(3).enumerated()), id: \.offset) { _, item in
            Link(destination: URL(string: "paradev://workspace/\(item.workspaceId)")!) {
              HStack(spacing: 6) {
                Circle()
                  .fill(item.state == "waiting" ? Color.orange : Color.green)
                  .frame(width: 6, height: 6)
                Text(item.workspace).font(.caption).lineLimit(1)
              }
            }
          }
        }
        Spacer(minLength: 0)
        if let plan = summary.plan, plan.total > 0 {
          Text("今日计划 \(plan.done)/\(plan.total)")
            .font(.caption)
            .foregroundStyle(.secondary)
        }
      } else {
        Spacer(minLength: 0)
        Text("连不上 devbox").font(.caption).foregroundStyle(.secondary)
        Spacer(minLength: 0)
      }
    }
    .containerBackground(.fill.tertiary, for: .widget)
    .widgetURL(URL(string: "paradev://"))
  }

  private func stat(_ count: Int, _ label: String, _ color: Color) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      Text("\(count)")
        .font(.system(size: 28, weight: .semibold, design: .rounded))
        .foregroundStyle(count > 0 ? color : .secondary)
      Text(label).font(.caption2).foregroundStyle(.secondary)
    }
  }
}

struct ParadevWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ParadevWidget", provider: Provider()) { entry in
      ParadevWidgetView(entry: entry)
    }
    .configurationDisplayName("Paradev")
    .description("等你处理的、正在跑的会话，和今天的计划进度。")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

@main
struct ParadevWidgetBundle: WidgetBundle {
  var body: some Widget {
    ParadevWidget()
  }
}
