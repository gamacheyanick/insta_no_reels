import SwiftUI

/// Accounts and settings, from the name at the top of the feed.
struct MenuView: View {
    enum Action {
        case switchTo(Account), add, remove, close
    }

    @ObservedObject var accounts: AccountStore
    let onAction: (Action) -> Void

    @State private var limit = Settings.dailyLimit
    @State private var hideReels = Settings.hideReelsInsideFeed
    @State private var reminder = Settings.refreshReminder
    @State private var copied = false
    @State private var confirmsRemoval = false
    @State private var sideStoreMissing = false

    var body: some View {
        NavigationStack {
            List {
                Section("Accounts") {
                    ForEach(accounts.accounts) { account in
                        Button { onAction(.switchTo(account)) } label: {
                            HStack {
                                Text(accounts.displayName(for: account))
                                Spacer()
                                if account.id == accounts.currentID { Image(systemName: "checkmark").foregroundStyle(.blue) }
                            }
                        }
                        .foregroundStyle(.primary)
                    }
                    Button("Add account") { onAction(.add) }
                    if accounts.accounts.count > 1 {
                        Button("Remove this account", role: .destructive) { confirmsRemoval = true }
                    }
                }

                Section {
                    Picker("Daily limit", selection: $limit) {
                        Text("Off").tag(0)
                        ForEach([10, 15, 20, 30, 45, 60], id: \.self) { Text("\($0) min").tag($0) }
                    }
                    Toggle("Hide reels in the feed", isOn: $hideReels)
                }

                Section {
                    Toggle("Remind me to refresh", isOn: $reminder)
                    Button("Open SideStore") {
                        guard let url = URL(string: "sidestore://") else { return }
                        UIApplication.shared.open(url) { opened in sideStoreMissing = !opened }
                    }
                } header: {
                    Text("SideStore")
                } footer: {
                    Text("Apps installed with a free Apple ID stop opening after 7 days unless SideStore refreshes them. The reminder comes every 5 days; turn it off once the daily shortcut works.")
                }

                Section {
                    Button(copied ? "Copied" : "Copy debug log") {
                        UIPasteboard.general.string = DebugLog.text
                        copied = true
                    }
                } footer: {
                    Text("Recent events in the app, including usernames. Nothing is sent anywhere.")
                }
            }
            .navigationTitle("InstaNoReels")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { onAction(.close) } } }
        }
        .onChange(of: limit) { _, value in Settings.dailyLimit = value }
        .onChange(of: hideReels) { _, value in Settings.hideReelsInsideFeed = value }
        .onChange(of: reminder) { _, value in
            Settings.refreshReminder = value
            RefreshReminder.schedule()
        }
        .confirmationDialog("Remove this account from the app?", isPresented: $confirmsRemoval, titleVisibility: .visible) {
            Button("Remove", role: .destructive) { onAction(.remove) }
        }
        .alert("SideStore isn't installed on this iPhone", isPresented: $sideStoreMissing) {}
    }
}

/// Covers the app once the day's minutes are used up.
struct LimitView: View {
    let minutes: Int
    let onMore: () -> Void
    let onLeave: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            Spacer()
            Image(systemName: "hourglass.bottomhalf.filled").font(.system(size: 52, weight: .light)).padding(.bottom, 8)
            Text("That's your \(minutes) minutes").font(.title2.bold())
            Text("You've reached today's limit.").foregroundStyle(.secondary)
            Spacer()
            Button(action: onLeave) { Text("Leave Instagram").frame(maxWidth: .infinity) }
                .buttonStyle(.borderedProminent).controlSize(.large)
            Button("5 more minutes", action: onMore).controlSize(.large).padding(.bottom, 12)
        }
        .padding(24)
    }
}
