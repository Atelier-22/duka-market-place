import UIKit
import WebKit
import Capacitor

final class DukaViewController: CAPBridgeViewController {
    var onReady: ((WKWebView) -> Void)?

    override func capacitorDidLoad() {
        guard let webView else { return }
        webView.allowsBackForwardNavigationGestures = true
        onReady?(webView)
    }
}

private struct GlassPiece: Equatable {
    struct Line: Equatable {
        let text: String
        let size: CGFloat
        let weight: String
        let soft: Bool
        let lines: Int
    }

    let id: String
    let kind: String
    let symbol: String?
    let frame: CGRect
    let radius: CGFloat
    let sticks: Bool
    let shelf: CGRect?
    let lines: [Line]

    init?(_ raw: [String: Any]) {
        guard let id = raw["id"] as? String, let kind = raw["kind"] as? String, let frame = Self.rect(raw), frame.width > 0, frame.height > 0 else { return nil }
        self.id = id
        self.kind = kind
        self.frame = frame
        symbol = raw["symbol"] as? String
        radius = Self.number(raw["radius"]) ?? 0
        sticks = raw["stick"] as? Bool ?? false
        shelf = (raw["shelf"] as? [String: Any]).flatMap(Self.rect)
        lines = (raw["lines"] as? [[String: Any]] ?? []).map {
            Line(text: $0["text"] as? String ?? "", size: Self.number($0["size"]) ?? 17, weight: $0["weight"] as? String ?? "regular", soft: $0["soft"] as? Bool ?? false, lines: $0["lines"] as? Int ?? 1)
        }
    }

    private static func number(_ value: Any?) -> CGFloat? { (value as? NSNumber).map { CGFloat($0.doubleValue) } }

    private static func rect(_ raw: [String: Any]) -> CGRect? {
        guard let x = number(raw["x"]), let y = number(raw["y"]), let w = number(raw["w"]), let h = number(raw["h"]) else { return nil }
        return CGRect(x: x, y: y, width: w, height: h)
    }
}

private final class ShelfView: UIView {
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? { nil }
}

@available(iOS 26.0, *)
private final class GlassView: UIVisualEffectView {
    let piece: GlassPiece
    private let onTap: () -> Void

    init(_ piece: GlassPiece, onTap: @escaping () -> Void) {
        self.piece = piece
        self.onTap = onTap
        let glass = UIGlassEffect(style: .regular)
        glass.isInteractive = piece.kind != "card"
        super.init(effect: glass)
        frame = piece.frame
        cornerConfiguration = piece.kind == "card" ? .corners(radius: .fixed(Double(piece.radius))) : .capsule()
        accessibilityElementsHidden = true
        if piece.kind == "card" {
            isUserInteractionEnabled = false
        } else {
            contentView.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
        }
        fill()
    }

    required init?(coder: NSCoder) { nil }

    @objc private func tapped() { onTap() }

    private func fill() {
        let weights: [String: UIFont.Weight] = ["medium": .medium, "semibold": .semibold, "bold": .bold]
        let labels = piece.lines.map { line -> UILabel in
            let label = UILabel()
            label.text = line.text
            label.font = .systemFont(ofSize: line.size, weight: weights[line.weight] ?? .regular)
            label.textColor = line.soft ? .secondaryLabel : .label
            label.numberOfLines = line.lines
            label.textAlignment = piece.kind == "button" ? .center : .natural
            return label
        }
        let text = UIStackView(arrangedSubviews: labels)
        text.axis = .vertical
        text.spacing = 4
        let row = UIStackView(arrangedSubviews: [text])
        row.alignment = .center
        row.spacing = 12
        if let symbol = piece.symbol {
            let icon = UIImageView(image: UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .medium)))
            icon.tintColor = .secondaryLabel
            icon.setContentHuggingPriority(.required, for: .horizontal)
            row.insertArrangedSubview(icon, at: 0)
        }
        row.translatesAutoresizingMaskIntoConstraints = false
        contentView.addSubview(row)
        NSLayoutConstraint.activate([
            row.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 18),
            row.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -18),
            row.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
        ])
    }
}

private struct ShellTab: Equatable {
    let id: String
    let label: String
    let symbol: String
    let badge: Int
    let initials: String?
    let photo: String?

    init?(_ raw: [String: Any]) {
        guard let id = raw["id"] as? String, let label = raw["label"] as? String, let symbol = raw["symbol"] as? String else { return nil }
        self.id = id
        self.label = label
        self.symbol = symbol
        badge = raw["badge"] as? Int ?? 0
        initials = raw["initials"] as? String
        photo = raw["photo"] as? String
    }

    var image: UIImage? { UIImage(systemName: symbol) }
    var badgeText: String? { badge > 0 ? (badge > 99 ? "99+" : String(badge)) : nil }
}

private final class ClearViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear
        view.isOpaque = false
    }
}

private final class ChromeView: UIView {
    weak var tabs: UITabBarController?
    weak var bar: UINavigationBar?

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        guard let hit = super.hitTest(point, with: event) else { return nil }
        if let bar, hit.isDescendant(of: bar) {
            var view: UIView? = hit
            while let candidate = view, candidate !== bar {
                if candidate is UIControl { return hit }
                view = candidate.superview
            }
            return nil
        }
        guard let tabBar = tabs?.tabBar, !tabBar.isHidden else { return nil }
        return tabBar.bounds.contains(tabBar.convert(point, from: self)) ? hit : nil
    }
}

final class DukaShellViewController: UIViewController, UITabBarControllerDelegate, WKScriptMessageHandler {
    private let web = DukaViewController()
    private let tabs = UITabBarController()
    private let bar = UINavigationBar()
    private let item = UINavigationItem()
    private let chrome = ChromeView()
    private weak var webView: WKWebView?
    private var current: [ShellTab] = []
    private var chromeHidden = true
    private var avatarKey: String?
    private let refresher = UIRefreshControl()
    private var refreshable = false
    private var glass: [String: UIView] = [:]
    private var glassPieces: [GlassPiece] = []
    private var glassHidden = false
    private var shelves: [(view: ShelfView, watch: NSKeyValueObservation)] = []
    private var scrollWatch: NSKeyValueObservation?
    private let cover = UIImageView(image: UIImage(named: "Splash"))

    override var childForStatusBarStyle: UIViewController? { web }
    override var childForStatusBarHidden: UIViewController? { web }

    override func viewDidLoad() {
        super.viewDidLoad()
        web.onReady = { [weak self] webView in
            guard let self else { return }
            self.webView = webView
            webView.configuration.userContentController.add(self, name: "dukaShell")
            webView.scrollView.bounces = true
            webView.scrollView.alwaysBounceVertical = true
            refresher.layer.zPosition = 1
            refresher.addTarget(self, action: #selector(pulled), for: .valueChanged)
            scrollWatch = webView.scrollView.observe(\.contentOffset) { [weak self] _, _ in
                MainActor.assumeIsolated { self?.stickGlass() }
            }
        }
        addChild(web)
        pin(web.view, to: view)
        web.didMove(toParent: self)

        chrome.tabs = tabs
        chrome.bar = bar
        chrome.alpha = 0
        chrome.isUserInteractionEnabled = false
        pin(chrome, to: view)

        tabs.delegate = self
        addChild(tabs)
        tabs.view.backgroundColor = .clear
        tabs.view.isOpaque = false
        pin(tabs.view, to: chrome)
        tabs.didMove(toParent: self)

        let appearance = UINavigationBarAppearance()
        appearance.configureWithTransparentBackground()
        bar.standardAppearance = appearance
        bar.scrollEdgeAppearance = appearance
        bar.items = [item]
        bar.translatesAutoresizingMaskIntoConstraints = false
        chrome.addSubview(bar)
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: chrome.safeAreaLayoutGuide.topAnchor),
            bar.leadingAnchor.constraint(equalTo: chrome.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: chrome.trailingAnchor),
        ])

        cover.backgroundColor = UIColor(red: 11 / 255, green: 61 / 255, blue: 46 / 255, alpha: 1)
        cover.contentMode = .scaleAspectFill
        cover.clipsToBounds = true
        pin(cover, to: view)
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in self?.liftCover() }
    }

    private func liftCover() {
        guard cover.superview != nil else { return }
        UIView.animate(withDuration: 0.2, animations: { self.cover.alpha = 0 }) { _ in self.cover.removeFromSuperview() }
    }

    private func pin(_ child: UIView, to parent: UIView) {
        child.translatesAutoresizingMaskIntoConstraints = false
        parent.addSubview(child)
        NSLayoutConstraint.activate([
            child.topAnchor.constraint(equalTo: parent.topAnchor),
            child.bottomAnchor.constraint(equalTo: parent.bottomAnchor),
            child.leadingAnchor.constraint(equalTo: parent.leadingAnchor),
            child.trailingAnchor.constraint(equalTo: parent.trailingAnchor),
        ])
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let state = message.body as? [String: Any] else { return }
        if let raw = state["glass"] as? [[String: Any]] {
            applyGlass(raw.compactMap(GlassPiece.init))
            return
        }
        if state["tap"] != nil {
            UIImpactFeedbackGenerator(style: .soft).impactOccurred()
            return
        }
        if state["openSettings"] != nil {
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            return
        }
        liftCover()
        applyRefresh(allowed: state["refreshable"] as? Bool ?? false, running: state["refreshing"] as? Bool ?? false)
        hideGlass(state["hidden"] as? Bool ?? false)
        let dark = state["dark"] as? Bool ?? false
        let look: UIUserInterfaceStyle = state["theme"] as? String == "system" ? .unspecified : dark ? .dark : .light
        overrideUserInterfaceStyle = look
        view.window?.overrideUserInterfaceStyle = look
        chrome.tintColor = state["eclipse"] as? Bool == true
            ? UIColor(red: 1.0, green: 0.77, blue: 0.29, alpha: 1)
            : dark
            ? UIColor(red: 0.36, green: 0.90, blue: 0.61, alpha: 1)
            : UIColor(red: 0.07, green: 0.48, blue: 0.30, alpha: 1)

        let next = (state["tabs"] as? [[String: Any]] ?? []).compactMap(ShellTab.init)
        applyTabs(next, selected: state["selected"] as? String)
        applyBar(back: state["back"] as? Bool ?? false, actions: state["actions"] as? [[String: Any]] ?? [])
        setChromeHidden(state["hidden"] as? Bool ?? false)
        #if targetEnvironment(simulator)
        scheduleSelfCheck()
        #endif
    }

    @objc private func pulled() { send("refresh") }

    private func applyRefresh(allowed: Bool, running: Bool) {
        guard let scroll = webView?.scrollView else { return }
        if allowed != refreshable {
            refreshable = allowed
            if !allowed, refresher.isRefreshing { refresher.endRefreshing() }
            scroll.refreshControl = allowed ? refresher : nil
        }
        guard allowed else { return }
        refresher.bounds.origin.y = -view.safeAreaInsets.top
        if running, !refresher.isRefreshing {
            refresher.beginRefreshing()
            scroll.setContentOffset(CGPoint(x: 0, y: -refresher.bounds.height), animated: true)
        } else if !running, refresher.isRefreshing {
            refresher.endRefreshing()
        }
    }

    private func hideGlass(_ hidden: Bool) {
        glassHidden = hidden
        glass.values.forEach { $0.isHidden = hidden }
    }

    private func applyGlass(_ next: [GlassPiece]) {
        guard #available(iOS 26.0, *), !UIAccessibility.isReduceTransparencyEnabled, let scroll = webView?.scrollView, next != glassPieces else { return }
        glassPieces = next
        glass.values.forEach { $0.removeFromSuperview() }
        shelves.forEach { $0.watch.invalidate(); $0.view.removeFromSuperview() }
        glass = [:]
        shelves = []
        var homes: [String: ShelfView] = [:]
        for piece in next {
            var parent: UIView = scroll
            if let shelf = piece.shelf {
                let key = "\(shelf)"
                if homes[key] == nil { homes[key] = addShelf(shelf, in: scroll) }
                guard let home = homes[key] else { continue }
                parent = home
            }
            let id = piece.id
            let view = GlassView(piece) { [weak self] in self?.call("dukaGlassTap", id) }
            view.isHidden = glassHidden
            parent.addSubview(view)
            glass[id] = view
        }
        stickGlass()
        call("dukaGlass", Array(glass.keys))
    }

    private func addShelf(_ rect: CGRect, in scroll: UIScrollView) -> ShelfView? {
        guard let inner = findScroller(rect, under: scroll, in: scroll) else { return nil }
        let view = ShelfView(frame: rect)
        view.clipsToBounds = true
        scroll.addSubview(view)
        view.bounds.origin.x = inner.contentOffset.x
        let watch = inner.observe(\.contentOffset) { [weak view] inner, _ in
            MainActor.assumeIsolated { view?.bounds.origin.x = inner.contentOffset.x }
        }
        shelves.append((view, watch))
        return view
    }

    private func findScroller(_ rect: CGRect, under view: UIView, in scroll: UIScrollView) -> UIScrollView? {
        for child in view.subviews {
            if let candidate = child as? UIScrollView, candidate.contentSize.width > candidate.bounds.width + 1 {
                let place = candidate.convert(candidate.bounds, to: scroll)
                if abs(place.minY - rect.minY) < 4, abs(place.width - rect.width) < 4, abs(place.height - rect.height) < 4 { return candidate }
            }
            if let found = findScroller(rect, under: child, in: scroll) { return found }
        }
        return nil
    }

    private func stickGlass() {
        guard let scroll = webView?.scrollView, let piece = glassPieces.first(where: \.sticks), let view = glass[piece.id] else { return }
        let top = scroll.contentOffset.y + self.view.safeAreaInsets.top + 2
        let travel = max(1, piece.frame.minY - self.view.safeAreaInsets.top - 2)
        let run = min(travel, 64)
        let part = min(1, max(0, (scroll.contentOffset.y - travel + run) / run))
        let buttons = CGFloat(item.rightBarButtonItems?.count ?? 0) * 58 + (item.rightBarButtonItems?.isEmpty == false ? 4 : 0)
        let height = piece.frame.height + (44 - piece.frame.height) * part
        view.frame = CGRect(x: piece.frame.minX, y: max(piece.frame.minY, top), width: piece.frame.width - buttons * part, height: height)
        view.layoutIfNeeded()
    }

    private func call(_ function: String, _ value: Any) {
        guard let data = try? JSONSerialization.data(withJSONObject: [value]), let json = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.\(function) && window.\(function)(\(json)[0])")
    }

    private func applyTabs(_ next: [ShellTab], selected: String?) {
        if next.map(\.id) != current.map(\.id) {
            avatarKey = nil
            if #available(iOS 18.0, *) {
                tabs.tabs = next.map { tab in
                    tab.id == "search"
                        ? UISearchTab(title: tab.label, image: tab.image, identifier: tab.id) { _ in ClearViewController() }
                        : UITab(title: tab.label, image: tab.image, identifier: tab.id) { _ in ClearViewController() }
                }
            } else {
                tabs.viewControllers = next.map { tab in
                    let controller = ClearViewController()
                    controller.tabBarItem = UITabBarItem(title: tab.label, image: tab.image, selectedImage: nil)
                    return controller
                }
            }
        }
        current = next
        tabs.tabBar.isHidden = next.isEmpty
        if let profile = next.first(where: { $0.id == "profile" }) { applyAvatar(profile) }
        for (index, tab) in next.enumerated() {
            if #available(iOS 18.0, *) {
                tabs.tab(forIdentifier: tab.id)?.badgeValue = tab.badgeText
            } else {
                tabs.viewControllers?[index].tabBarItem.badgeValue = tab.badgeText
            }
            guard tab.id == selected else { continue }
            if #available(iOS 18.0, *) {
                if tabs.selectedTab?.identifier != tab.id { tabs.selectedTab = tabs.tab(forIdentifier: tab.id) }
            } else if tabs.selectedIndex != index {
                tabs.selectedIndex = index
            }
        }
    }

    private func applyAvatar(_ tab: ShellTab) {
        let key = "\(tab.initials ?? "")|\(tab.photo ?? "")"
        guard key != avatarKey else { return }
        avatarKey = key
        guard let initials = tab.initials else {
            setImage(tab.image, for: tab.id)
            return
        }
        setImage(avatar(initials: initials, picture: nil), for: tab.id)
        guard let photo = tab.photo, let url = URL(string: photo), url.scheme == "https" else { return }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            DispatchQueue.main.async {
                guard let self, self.avatarKey == key, let data, let picture = UIImage(data: data) else { return }
                self.setImage(self.avatar(initials: initials, picture: picture), for: tab.id)
            }
        }.resume()
    }

    private func setImage(_ image: UIImage?, for id: String) {
        if #available(iOS 18.0, *) {
            tabs.tab(forIdentifier: id)?.image = image
        } else if let index = current.firstIndex(where: { $0.id == id }) {
            tabs.viewControllers?[index].tabBarItem.image = image
        }
    }

    private func avatar(initials: String, picture: UIImage?) -> UIImage {
        let box = CGRect(x: 0, y: 0, width: 28, height: 28)
        return UIGraphicsImageRenderer(bounds: box).image { _ in
            UIBezierPath(ovalIn: box).addClip()
            if let picture, picture.size.width > 0, picture.size.height > 0 {
                let scale = max(box.width / picture.size.width, box.height / picture.size.height)
                let size = CGSize(width: picture.size.width * scale, height: picture.size.height * scale)
                picture.draw(in: CGRect(x: (box.width - size.width) / 2, y: (box.height - size.height) / 2, width: size.width, height: size.height))
                return
            }
            UIColor(red: 0.07, green: 0.48, blue: 0.30, alpha: 1).setFill()
            UIRectFill(box)
            let text = NSAttributedString(string: initials, attributes: [.font: UIFont.systemFont(ofSize: 12, weight: .bold), .foregroundColor: UIColor.white])
            let size = text.size()
            text.draw(at: CGPoint(x: (box.width - size.width) / 2, y: (box.height - size.height) / 2))
        }.withRenderingMode(.alwaysOriginal)
    }

    private func applyBar(back: Bool, actions: [[String: Any]]) {
        if back != (item.leftBarButtonItem != nil) {
            let button = back ? UIBarButtonItem(primaryAction: UIAction(image: UIImage(systemName: "chevron.backward")) { [weak self] _ in self?.send("back") }) : nil
            button?.accessibilityLabel = "Back"
            button?.tintColor = .label
            item.setLeftBarButton(button, animated: true)
        }
        let ids = actions.compactMap { $0["id"] as? String }
        let shown = (item.rightBarButtonItems ?? []).compactMap(\.accessibilityIdentifier)
        if ids != shown {
            let buttons = actions.compactMap { raw -> UIBarButtonItem? in
                guard let id = raw["id"] as? String, let symbol = raw["symbol"] as? String else { return nil }
                let button = UIBarButtonItem(primaryAction: UIAction(image: UIImage(systemName: symbol)) { [weak self] _ in self?.send(id) })
                button.accessibilityIdentifier = id
                button.accessibilityLabel = raw["label"] as? String
                button.tintColor = .label
                return button
            }
            item.setRightBarButtonItems(buttons, animated: true)
        }
        if #available(iOS 26.0, *) {
            for raw in actions {
                let count = raw["badge"] as? Int ?? 0
                item.rightBarButtonItems?.first { $0.accessibilityIdentifier == raw["id"] as? String }?.badge = count > 0 ? .count(count) : nil
            }
        }
    }

    private func setChromeHidden(_ hidden: Bool) {
        guard hidden != chromeHidden else { return }
        chromeHidden = hidden
        chrome.isUserInteractionEnabled = !hidden
        UIView.animate(withDuration: UIAccessibility.isReduceMotionEnabled ? 0 : 0.22) { self.chrome.alpha = hidden ? 0 : 1 }
    }

    private func send(_ id: String) { call("dukaShell", id) }

    @available(iOS 18.0, *)
    func tabBarController(_ controller: UITabBarController, shouldSelectTab tab: UITab) -> Bool {
        send(tab.identifier)
        return true
    }

    func tabBarController(_ controller: UITabBarController, shouldSelect viewController: UIViewController) -> Bool {
        if #available(iOS 18.0, *) { return true }
        guard let index = controller.viewControllers?.firstIndex(of: viewController), current.indices.contains(index) else { return false }
        send(current[index].id)
        return true
    }

    #if targetEnvironment(simulator)
    private var checked = false

    private func scheduleSelfCheck() {
        let defaults = UserDefaults.standard
        guard !checked, !chromeHidden else { return }
        checked = true
        if let script = defaults.string(forKey: "dukaScript") { webView?.evaluateJavaScript(script) }
        if let path = defaults.string(forKey: "dukaPath") {
            webView?.evaluateJavaScript("history.pushState(null,'','\(path)');window.dispatchEvent(new PopStateEvent('popstate'))")
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
            guard let self, let window = self.view.window else { return }
            let scroll = defaults.integer(forKey: "dukaScroll")
            let shelf = defaults.integer(forKey: "dukaShelf")
            if shelf > 0, let rect = self.glassPieces.compactMap(\.shelf).first, let main = self.webView?.scrollView {
                self.findScroller(rect, under: main, in: main)?.setContentOffset(CGPoint(x: shelf, y: 0), animated: false)
            }
            if defaults.bool(forKey: "dukaPull") {
                Timer.scheduledTimer(withTimeInterval: 0.4, repeats: true) { [weak self] _ in
                    MainActor.assumeIsolated { self?.applyRefresh(allowed: true, running: true) }
                }
            }
            if scroll > 0 { self.webView?.scrollView.setContentOffset(CGPoint(x: 0, y: scroll), animated: false) }
            func name(_ x: CGFloat, _ y: CGFloat) -> String {
                window.hitTest(CGPoint(x: x, y: y), with: nil).map { String(describing: type(of: $0)) } ?? "nil"
            }
            let size = window.bounds.size
            let tabFrame = self.tabs.tabBar.convert(self.tabs.tabBar.bounds, to: window)
            let report = [
                "middle=\(name(size.width / 2, size.height / 2))",
                "aboveTabs=\(name(size.width / 2, tabFrame.minY - 12))",
                "tab=\(name(70, tabFrame.midY - 10))",
                "search=\(name(size.width - 55, tabFrame.midY - 10))",
                "cart=\(name(size.width - 36, window.safeAreaInsets.top + 24))",
                "topMiddle=\(name(size.width / 2, window.safeAreaInsets.top + 24))",
                "tabFrame=\(tabFrame)",
                "glass=\(self.glass.count) of \(self.glassPieces.count), shelves=\(self.shelves.count), refresh=\(self.webView?.scrollView.refreshControl != nil)",
                "bar=\(self.bar.convert(self.bar.bounds, to: window))",
            ].joined(separator: "\n")
            let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            try? report.write(to: folder.appendingPathComponent("check.txt"), atomically: true, encoding: .utf8)
        }
    }
    #endif
}
