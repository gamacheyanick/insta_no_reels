import UIKit

enum Tab: Int, CaseIterable {
    case home, search, create, messages, profile

    init?(name: String) {
        switch name {
        case "home": self = .home
        case "search": self = .search
        case "messages": self = .messages
        case "profile": self = .profile
        default: return nil
        }
    }

    var title: String {
        switch self {
        case .home: return "Home"
        case .search: return "Search"
        case .create: return "Create"
        case .messages: return "Messages"
        case .profile: return "Profile"
        }
    }

    func icon(selected: Bool) -> UIImage? {
        let name: String
        switch self {
        case .home: name = selected ? "house.fill" : "house"
        case .search: name = "magnifyingglass"
        case .create: name = "plus.app"
        case .messages: name = selected ? "paperplane.fill" : "paperplane"
        case .profile: name = selected ? "person.crop.circle.fill" : "person.crop.circle"
        }
        return UIImage(systemName: name, withConfiguration: UIImage.SymbolConfiguration(pointSize: 22, weight: selected ? .bold : .regular))
    }
}

/// Instagram's bar: icons only, 49pt plus the home indicator.
@MainActor
final class TabBar: UIView {
    static let height: CGFloat = 49
    var onTap: (Tab) -> Void = { _ in }
    var onHoldProfile: () -> Void = {}

    private var buttons: [Tab: UIButton] = [:]
    private let badge = UILabel()
    private let avatar = UIImageView()
    private var avatarURL: String?

    var selected: Tab = .home { didSet { update() } }

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .systemBackground
        let line = UIView()
        line.backgroundColor = .separator
        let row = UIStackView()
        row.distribution = .fillEqually
        for view in [line, row] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
        }
        for tab in Tab.allCases {
            let button = UIButton(type: .custom)
            button.tintColor = .label
            button.accessibilityLabel = tab.title
            button.accessibilityIdentifier = "tab-\(tab.title.lowercased())"
            button.addAction(UIAction { [weak self] _ in
                UIImpactFeedbackGenerator(style: .light).impactOccurred(intensity: 0.6)
                self?.onTap(tab)
            }, for: .touchUpInside)
            buttons[tab] = button
            row.addArrangedSubview(button)
        }
        buttons[.profile]?.addGestureRecognizer(UILongPressGestureRecognizer(target: self, action: #selector(heldProfile)))

        avatar.contentMode = .scaleAspectFill
        avatar.clipsToBounds = true
        avatar.layer.cornerRadius = 13
        avatar.isHidden = true
        badge.font = .systemFont(ofSize: 11, weight: .bold)
        badge.textColor = .white
        badge.backgroundColor = .systemRed
        badge.textAlignment = .center
        badge.layer.cornerRadius = 8.5
        badge.clipsToBounds = true
        badge.isHidden = true
        for (view, tab) in [(avatar, Tab.profile), (badge, .messages)] as [(UIView, Tab)] {
            view.translatesAutoresizingMaskIntoConstraints = false
            buttons[tab]?.addSubview(view)
        }
        guard let profile = buttons[.profile], let messages = buttons[.messages] else { return }
        NSLayoutConstraint.activate([
            line.topAnchor.constraint(equalTo: topAnchor),
            line.leadingAnchor.constraint(equalTo: leadingAnchor),
            line.trailingAnchor.constraint(equalTo: trailingAnchor),
            line.heightAnchor.constraint(equalToConstant: 0.33),
            row.topAnchor.constraint(equalTo: topAnchor),
            row.leadingAnchor.constraint(equalTo: leadingAnchor),
            row.trailingAnchor.constraint(equalTo: trailingAnchor),
            row.heightAnchor.constraint(equalToConstant: Self.height),
            avatar.widthAnchor.constraint(equalToConstant: 26),
            avatar.heightAnchor.constraint(equalToConstant: 26),
            avatar.centerXAnchor.constraint(equalTo: profile.centerXAnchor),
            avatar.centerYAnchor.constraint(equalTo: profile.centerYAnchor),
            badge.heightAnchor.constraint(equalToConstant: 17),
            badge.widthAnchor.constraint(greaterThanOrEqualToConstant: 17),
            badge.leadingAnchor.constraint(equalTo: messages.centerXAnchor, constant: 4),
            badge.topAnchor.constraint(equalTo: messages.topAnchor, constant: 7),
        ])
        update()
    }

    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    @objc private func heldProfile(_ gesture: UILongPressGestureRecognizer) {
        guard gesture.state == .began else { return }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        onHoldProfile()
    }

    private func update() {
        for (tab, button) in buttons {
            let hasAvatar = tab == .profile && !avatar.isHidden
            button.setImage(hasAvatar ? nil : tab.icon(selected: tab == selected), for: .normal)
            button.accessibilityTraits = tab == selected ? [.button, .selected] : .button
        }
        avatar.layer.borderWidth = selected == .profile ? 2 : 0
        avatar.layer.borderColor = UIColor.label.resolvedColor(with: traitCollection).cgColor
    }

    override func traitCollectionDidChange(_ previous: UITraitCollection?) {
        super.traitCollectionDidChange(previous)
        update() // CGColors don't follow light/dark by themselves
    }

    func setUnread(_ count: Int) {
        badge.isHidden = count <= 0
        badge.text = count > 9 ? " 9+ " : "\(count)"
        buttons[.messages]?.accessibilityValue = count > 0 ? "\(count) unread" : nil
    }

    func setAvatar(_ address: String?) {
        guard address != avatarURL else { return }
        avatarURL = address
        avatar.isHidden = true
        update()
        guard let address, let url = URL(string: address, relativeTo: AppConfig.baseURL) else { return }
        Task {
            guard let (data, _) = try? await URLSession.shared.data(from: url.absoluteURL), let image = UIImage(data: data), avatarURL == address else { return }
            avatar.image = image
            avatar.isHidden = false
            update()
        }
    }
}
