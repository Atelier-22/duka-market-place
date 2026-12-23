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
    private let cover = UIImageView(image: UIImage(named: "Splash"))

    override var childForStatusBarStyle: UIViewController? { web }
    override var childForStatusBarHidden: UIViewController? { web }

    override func viewDidLoad() {
        super.viewDidLoad()
        web.onReady = { [weak self] webView in
            guard let self else { return }
            self.webView = webView
            webView.configuration.userContentController.add(self, name: "dukaShell")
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
        liftCover()
        let dark = state["dark"] as? Bool ?? false
        overrideUserInterfaceStyle = dark ? .dark : .light
        chrome.tintColor = dark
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

    private func send(_ id: String) {
        guard let data = try? JSONSerialization.data(withJSONObject: [id]), let json = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.dukaShell && window.dukaShell(\(json)[0])")
    }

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
                "bar=\(self.bar.convert(self.bar.bounds, to: window))",
            ].joined(separator: "\n")
            let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            try? report.write(to: folder.appendingPathComponent("check.txt"), atomically: true, encoding: .utf8)
        }
    }
    #endif
}
