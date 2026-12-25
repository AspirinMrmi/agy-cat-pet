import AppKit
import Foundation
import WebKit

/// Window docking & visibility modes so Antigravity, Claude Code, and Codex CLI
/// users can each anchor the pet cleanly to their workflow.
enum FollowMode: String, Codable {
    case antigravity = "antigravity"
    case agentApps = "agent_apps"
    case always = "always"
}

struct PetConfig: Codable {
    var relCenterX: Double = 110.0
    var offsetFromBottom: Double = 118.0
    var followMode: FollowMode = .antigravity
    var soundEnabled: Bool = true
    var locked: Bool = false
    var coat: String = "black"

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        relCenterX = try c.decodeIfPresent(Double.self, forKey: .relCenterX) ?? 110.0
        offsetFromBottom = try c.decodeIfPresent(Double.self, forKey: .offsetFromBottom) ?? 118.0
        followMode = try c.decodeIfPresent(FollowMode.self, forKey: .followMode) ?? .antigravity
        soundEnabled = try c.decodeIfPresent(Bool.self, forKey: .soundEnabled) ?? true
        locked = try c.decodeIfPresent(Bool.self, forKey: .locked) ?? false
        coat = try c.decodeIfPresent(String.self, forKey: .coat) ?? "black"
    }
}

struct HitCircle {
    var x: CGFloat
    var y: CGFloat
    var r: CGFloat
}

final class CatPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    private let panelW: CGFloat = 380
    private let panelH: CGFloat = 190
    private let launchAgentLabel = "com.agy-cat-pet.agent"

    private let agentBundleIDs: Set<String> = [
        "com.google.antigravity",
        "com.apple.Terminal",
        "com.googlecode.iterm2",
        "com.mitchellh.ghostty",
        "dev.warp.Warp-Stable",
        "net.kovidgoyal.kitty",
        "org.alacritty",
        "com.github.wez.wezterm",
        "com.microsoft.VSCode",
        "com.todesktop.230313mzl4w4u92", // Cursor
    ]

    private let cacheDir: URL = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent(".cache/agy-cat-pet", isDirectory: true)
    private var configURL: URL { cacheDir.appendingPathComponent("config.json") }
    private var eventURL: URL { cacheDir.appendingPathComponent("event.json") }
    private var lockURL: URL { cacheDir.appendingPathComponent("cat-pet.lock") }
    private var launchAgentURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/LaunchAgents/\(launchAgentLabel).plist")
    }

    private var lockFD: Int32 = -1
    private var config = PetConfig()
    private var panel: CatPanel!
    private var webView: WKWebView!
    private var statusItem: NSStatusItem!
    private var statusLabelItem: NSMenuItem!
    private var coatItems: [String: NSMenuItem] = [:]
    private var followItems: [FollowMode: NSMenuItem] = [:]
    private var soundItem: NSMenuItem!
    private var lockItem: NSMenuItem!
    private var loginItem: NSMenuItem!

    private var catHit = HitCircle(x: 168, y: 124, r: 44)
    private var yarnHit = HitCircle(x: 292, y: 146, r: 30)
    private var isDraggingInWeb = false
    private var isDraggingPanel = false
    private var webReady = false

    private var lastEventSeq: Int64 = 0
    private var lastEventMtime: TimeInterval = 0
    private var lastTargetFrame: CGRect?
    private var forceShowUntil: Date = .distantPast

    func applicationDidFinishLaunching(_ notification: Notification) {
        try? FileManager.default.createDirectory(at: cacheDir, withIntermediateDirectories: true)
        if !acquireSingleInstanceLock() {
            NSApp.terminate(nil)
            return
        }

        loadConfig()
        setupStatusBar()
        setupPanel()
        positionPanel(initial: true)
        startTimers()
    }

    func applicationWillTerminate(_ notification: Notification) {
        if lockFD >= 0 {
            flock(lockFD, LOCK_UN)
            close(lockFD)
            lockFD = -1
        }
    }

    private func acquireSingleInstanceLock() -> Bool {
        let fd = open(lockURL.path, O_CREAT | O_RDWR, 0o644)
        if fd < 0 { return true }
        if flock(fd, LOCK_EX | LOCK_NB) != 0 {
            close(fd)
            return false
        }
        lockFD = fd
        return true
    }

    private func loadConfig() {
        guard let data = try? Data(contentsOf: configURL),
              let decoded = try? JSONDecoder().decode(PetConfig.self, from: data) else {
            return
        }
        config = decoded
    }

    private func saveConfig() {
        if let data = try? JSONEncoder().encode(config) {
            try? data.write(to: configURL, options: .atomic)
        }
    }

    // MARK: - Menu Bar Icon & Controls

    private func makeCatMenuIcon() -> NSImage {
        let size = NSSize(width: 18, height: 18)
        let img = NSImage(size: size, flipped: false) { _ in
            NSColor.labelColor.setFill()
            let path = NSBezierPath()
            path.move(to: NSPoint(x: 3.2, y: 9.5))
            path.line(to: NSPoint(x: 2.5, y: 15.8))
            path.line(to: NSPoint(x: 6.8, y: 12.6))
            path.curve(to: NSPoint(x: 11.2, y: 12.6),
                       controlPoint1: NSPoint(x: 8.2, y: 13.3),
                       controlPoint2: NSPoint(x: 9.8, y: 13.3))
            path.line(to: NSPoint(x: 15.5, y: 15.8))
            path.line(to: NSPoint(x: 14.8, y: 9.5))
            path.curve(to: NSPoint(x: 9.0, y: 2.4),
                       controlPoint1: NSPoint(x: 16.0, y: 5.5),
                       controlPoint2: NSPoint(x: 13.0, y: 2.4))
            path.curve(to: NSPoint(x: 3.2, y: 9.5),
                       controlPoint1: NSPoint(x: 5.0, y: 2.4),
                       controlPoint2: NSPoint(x: 2.0, y: 5.5))
            path.close()
            path.fill()

            NSGraphicsContext.current?.compositingOperation = .clear
            NSBezierPath(ovalIn: NSRect(x: 5.3, y: 6.8, width: 2.3, height: 2.8)).fill()
            NSBezierPath(ovalIn: NSRect(x: 10.4, y: 6.8, width: 2.3, height: 2.8)).fill()
            return true
        }
        img.isTemplate = true
        return img
    }

    private func setupStatusBar() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let btn = statusItem.button {
            btn.image = makeCatMenuIcon()
            btn.toolTip = "AGY Cat Pet"
        }

        let menu = NSMenu()
        statusLabelItem = NSMenuItem(title: "AGY Cat Pet — Ready", action: nil, keyEquivalent: "")
        statusLabelItem.isEnabled = false
        menu.addItem(statusLabelItem)
        menu.addItem(.separator())

        // Pet selector (all 7 original species)
        let petsRoot = NSMenuItem(title: "Pet (All 7)", action: nil, keyEquivalent: "")
        let petsSub = NSMenu()
        let coats: [(String, String)] = [
            ("Black Cat (小黑猫)", "black"),
            ("Orange Striped Cat (橘猫)", "orange"),
            ("Brown Dog (小棕狗)", "dog"),
            ("Pug (巴哥犬)", "pug"),
            ("Dachshund (腊肠犬)", "dachshund"),
            ("Golden Hamster (金丝熊仓鼠)", "hamster"),
            ("Grey Rabbit (灰兔)", "rabbit"),
        ]
        for (title, key) in coats {
            let item = NSMenuItem(title: title, action: #selector(selectCoat(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = key
            item.state = (config.coat == key) ? .on : .off
            petsSub.addItem(item)
            coatItems[key] = item
        }
        petsRoot.submenu = petsSub
        menu.addItem(petsRoot)

        // All 11 interactive actions
        let actionsRoot = NSMenuItem(title: "Trigger Action (All 11)", action: nil, keyEquivalent: "")
        let actionsSub = NSMenu()
        let actions: [(String, String)] = [
            ("Move (Walk)", "walk"),
            ("Left Click (Paw Left)", "pawLeft"),
            ("Right Click (Paw Right)", "pawRight"),
            ("Middle Click (Paw Both)", "pawBoth"),
            ("Drag Yarn (Stretch)", "stretch"),
            ("Load (Thinking)", "loading"),
            ("Scroll (Roll)", "roll"),
            ("Volume (Vocal!)", "meow"),
            ("Shake Gently (Purr / Play)", "purr360"),
            ("Shake Hard (Dizzy)", "spinFall"),
            ("Rest (Sleep Zzz)", "sleep"),
        ]
        for (title, key) in actions {
            let item = NSMenuItem(title: title, action: #selector(triggerAction(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = key
            actionsSub.addItem(item)
        }
        actionsRoot.submenu = actionsSub
        menu.addItem(actionsRoot)

        // Window follow mode (Antigravity / Terminals+IDEs for Claude Code & Codex / Always)
        let followRoot = NSMenuItem(title: "Dock & Visibility", action: nil, keyEquivalent: "")
        let followSub = NSMenu()
        let modes: [(String, FollowMode)] = [
            ("Follow Antigravity Only", .antigravity),
            ("Follow Antigravity / Terminal / IDE (Claude & Codex)", .agentApps),
            ("Always Visible (Free Float)", .always),
        ]
        for (title, mode) in modes {
            let item = NSMenuItem(title: title, action: #selector(selectFollowMode(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = mode.rawValue
            item.state = (config.followMode == mode) ? .on : .off
            followSub.addItem(item)
            followItems[mode] = item
        }
        followRoot.submenu = followSub
        menu.addItem(followRoot)
        menu.addItem(.separator())

        soundItem = NSMenuItem(title: "Sound Effects", action: #selector(toggleSound), keyEquivalent: "")
        soundItem.target = self
        soundItem.state = config.soundEnabled ? .on : .off
        menu.addItem(soundItem)

        lockItem = NSMenuItem(title: "Lock Position", action: #selector(toggleLock), keyEquivalent: "")
        lockItem.target = self
        lockItem.state = config.locked ? .on : .off
        menu.addItem(lockItem)

        loginItem = NSMenuItem(title: "Launch at Login", action: #selector(toggleLaunchAtLogin), keyEquivalent: "")
        loginItem.target = self
        loginItem.state = FileManager.default.fileExists(atPath: launchAgentURL.path) ? .on : .off
        menu.addItem(loginItem)

        let resetItem = NSMenuItem(title: "Reset Position Above Chat Box", action: #selector(resetPosition), keyEquivalent: "")
        resetItem.target = self
        menu.addItem(resetItem)

        menu.addItem(.separator())
        let quitItem = NSMenuItem(title: "Quit Cat Pet", action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)

        statusItem.menu = menu
    }

    @objc private func selectCoat(_ sender: NSMenuItem) {
        guard let coat = sender.representedObject as? String else { return }
        applyCoatSelection(coat, notifyWeb: true)
    }

    private func applyCoatSelection(_ coat: String, notifyWeb: Bool) {
        guard coatItems[coat] != nil else { return }
        config.coat = coat
        for (k, item) in coatItems {
            item.state = (k == coat) ? .on : .off
        }
        saveConfig()
        if notifyWeb {
            forceShowUntil = Date().addingTimeInterval(5.0)
            panel.orderFrontRegardless()
            evalJS("window.__catPet && window.__catPet.setCoat(\(jsString(coat)), true)")
        }
    }

    @objc private func selectFollowMode(_ sender: NSMenuItem) {
        guard let raw = sender.representedObject as? String,
              let mode = FollowMode(rawValue: raw) else { return }
        config.followMode = mode
        for (m, item) in followItems {
            item.state = (m == mode) ? .on : .off
        }
        saveConfig()
        updateWindowTracking()
    }

    @objc private func triggerAction(_ sender: NSMenuItem) {
        guard let action = sender.representedObject as? String else { return }
        forceShowUntil = Date().addingTimeInterval(5.0)
        panel.orderFrontRegardless()
        evalJS("window.__catPet && window.__catPet.trigger(\(jsString(action)), \(jsString(sender.title)))")
    }

    @objc private func toggleSound() {
        config.soundEnabled.toggle()
        soundItem.state = config.soundEnabled ? .on : .off
        saveConfig()
        evalJS("window.__catPet && window.__catPet.setSound(\(config.soundEnabled ? "true" : "false"))")
    }

    @objc private func toggleLock() {
        config.locked.toggle()
        lockItem.state = config.locked ? .on : .off
        saveConfig()
        evalJS("window.__catPet && window.__catPet.setLocked(\(config.locked ? "true" : "false"))")
    }

    @objc private func toggleLaunchAtLogin() {
        let fm = FileManager.default
        if fm.fileExists(atPath: launchAgentURL.path) {
            try? fm.removeItem(at: launchAgentURL)
            loginItem.state = .off
            return
        }
        let exePath = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath().path
        let plist = """
        <?xml version="1.0" encoding="UTF-8"?>
        <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
        <plist version="1.0">
        <dict>
            <key>Label</key>
            <string>\(launchAgentLabel)</string>
            <key>ProgramArguments</key>
            <array>
                <string>\(exePath)</string>
            </array>
            <key>RunAtLoad</key>
            <true/>
            <key>KeepAlive</key>
            <false/>
        </dict>
        </plist>
        """
        try? fm.createDirectory(at: launchAgentURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? plist.write(to: launchAgentURL, atomically: true, encoding: .utf8)
        loginItem.state = fm.fileExists(atPath: launchAgentURL.path) ? .on : .off
    }

    @objc private func resetPosition() {
        config.relCenterX = 110.0
        config.offsetFromBottom = 118.0
        saveConfig()
        forceShowUntil = Date().addingTimeInterval(3.0)
        positionPanel(initial: true)
        panel.orderFrontRegardless()
    }

    @objc private func quitApp() {
        NSApp.terminate(nil)
    }

    // MARK: - Transparent Floating Panel + WKWebView

    private func resolveIndexHTML() -> URL? {
        let fm = FileManager.default
        // 1. Optional --web-dir CLI flag
        if let idx = CommandLine.arguments.firstIndex(of: "--web-dir"), idx + 1 < CommandLine.arguments.count {
            let u = URL(fileURLWithPath: CommandLine.arguments[idx + 1]).appendingPathComponent("index.html")
            if fm.fileExists(atPath: u.path) { return u }
        }
        // 2. Sibling ../web/index.html (repo or installed plugin layout)
        let exeRoot = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
            .deletingLastPathComponent().deletingLastPathComponent()
        let sibling = exeRoot.appendingPathComponent("web/index.html")
        if fm.fileExists(atPath: sibling.path) { return sibling }

        // 3. Shared install directory ~/.local/share/agy-cat-pet/web/index.html
        let shared = fm.homeDirectoryForCurrentUser.appendingPathComponent(".local/share/agy-cat-pet/web/index.html")
        if fm.fileExists(atPath: shared.path) { return shared }
        return nil
    }

    private func setupPanel() {
        let rect = NSRect(x: 400, y: 200, width: panelW, height: panelH)
        panel = CatPanel(
            contentRect: rect,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        panel.ignoresMouseEvents = true

        let userContent = WKUserContentController()
        userContent.add(self, name: "catBridge")

        let webCfg = WKWebViewConfiguration()
        webCfg.userContentController = userContent
        webCfg.mediaTypesRequiringUserActionForPlayback = []

        webView = WKWebView(frame: NSRect(x: 0, y: 0, width: panelW, height: panelH), configuration: webCfg)
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        webView.autoresizingMask = [.width, .height]

        panel.contentView = webView

        guard let htmlURL = resolveIndexHTML() else {
            fputs("agy-cat-pet: unable to locate web/index.html\n", stderr)
            NSApp.terminate(nil)
            return
        }
        webView.loadFileURL(htmlURL, allowingReadAccessTo: htmlURL.deletingLastPathComponent())
        panel.orderFrontRegardless()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webReady = true
        evalJS("window.__catPet && window.__catPet.setSound(\(config.soundEnabled ? "true" : "false"))")
        evalJS("window.__catPet && window.__catPet.setLocked(\(config.locked ? "true" : "false"))")
        if config.coat != "black" {
            evalJS("window.__catPet && window.__catPet.setCoat(\(jsString(config.coat)), false)")
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let type = body["type"] as? String else { return }

        switch type {
        case "hitboxes":
            if let c = body["cat"] as? [String: Any],
               let x = c["x"] as? Double, let y = c["y"] as? Double, let r = c["r"] as? Double {
                catHit = HitCircle(x: x, y: y, r: r)
            }
            if let yObj = body["yarn"] as? [String: Any],
               let x = yObj["x"] as? Double, let y = yObj["y"] as? Double, let r = yObj["r"] as? Double {
                yarnHit = HitCircle(x: x, y: y, r: r)
            }
            isDraggingInWeb = (body["dragging"] as? Bool) ?? false

        case "dragStart":
            if !config.locked {
                isDraggingPanel = true
                panel.ignoresMouseEvents = false
            }

        case "dragMove":
            guard isDraggingPanel, !config.locked,
                  let dx = body["dx"] as? Double,
                  let dy = body["dy"] as? Double else { return }
            var origin = panel.frame.origin
            origin.x += CGFloat(dx)
            origin.y -= CGFloat(dy)
            panel.setFrameOrigin(origin)

        case "dragEnd":
            if isDraggingPanel {
                isDraggingPanel = false
                if let win = lastTargetFrame ?? findTargetWindowFrame() {
                    config.relCenterX = Double(panel.frame.midX - win.midX)
                    config.offsetFromBottom = Double(panel.frame.minY - win.minY)
                    saveConfig()
                }
            }

        default:
            break
        }
    }

    // MARK: - Timers: Mouse Hit-Test, Window Docking, Hook Event Polling

    private func startTimers() {
        Timer.scheduledTimer(withTimeInterval: 0.035, repeats: true) { [weak self] _ in
            self?.tickMouse()
        }
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            self?.updateWindowTracking()
        }
        Timer.scheduledTimer(withTimeInterval: 0.15, repeats: true) { [weak self] _ in
            self?.pollHookEvent()
        }
    }

    private func tickMouse() {
        guard panel.isVisible else { return }
        if isDraggingPanel || isDraggingInWeb {
            if panel.ignoresMouseEvents { panel.ignoresMouseEvents = false }
            return
        }
        let mouse = NSEvent.mouseLocation
        let frame = panel.frame
        let lx = mouse.x - frame.minX
        let ly = frame.maxY - mouse.y
        let overCat = hypot(lx - catHit.x, ly - catHit.y) <= catHit.r
        let overYarn = hypot(lx - yarnHit.x, ly - yarnHit.y) <= yarnHit.r
        let wantInteractive = overCat || overYarn
        if panel.ignoresMouseEvents == wantInteractive {
            panel.ignoresMouseEvents = !wantInteractive
        }
    }

    private func frontmostTargetPID() -> pid_t? {
        guard let front = NSWorkspace.shared.frontmostApplication else { return nil }
        let bid = front.bundleIdentifier ?? ""
        let name = (front.localizedName ?? "").lowercased()
        switch config.followMode {
        case .antigravity:
            return (bid == "com.google.antigravity" || name == "antigravity") ? front.processIdentifier : nil
        case .agentApps:
            return (agentBundleIDs.contains(bid) || name == "antigravity") ? front.processIdentifier : nil
        case .always:
            return front.processIdentifier
        }
    }

    private func findWindowFrame(for pids: Set<pid_t>) -> CGRect? {
        guard !pids.isEmpty else { return nil }
        let primaryH = NSScreen.screens.first?.frame.height ?? 1080
        let optionsList: [CGWindowListOption] = [
            [.optionOnScreenOnly, .excludeDesktopElements],
            [.optionAll, .excludeDesktopElements],
        ]
        for opts in optionsList {
            guard let list = CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]] else { continue }
            var best: CGRect?
            var bestArea: CGFloat = 0
            for w in list {
                guard let pid = w[kCGWindowOwnerPID as String] as? pid_t, pids.contains(pid),
                      let layer = w[kCGWindowLayer as String] as? Int, layer == 0,
                      let boundsDict = w[kCGWindowBounds as String] as? [String: Any],
                      let cgRect = CGRect(dictionaryRepresentation: boundsDict as CFDictionary),
                      cgRect.width >= 300, cgRect.height >= 200 else { continue }
                let area = cgRect.width * cgRect.height
                if area > bestArea {
                    bestArea = area
                    let appKitY = primaryH - cgRect.origin.y - cgRect.height
                    best = CGRect(x: cgRect.origin.x, y: appKitY, width: cgRect.width, height: cgRect.height)
                }
            }
            if let found = best { return found }
        }
        return nil
    }

    private func findTargetWindowFrame() -> CGRect? {
        if config.followMode == .always { return nil }
        if let fpid = frontmostTargetPID(), let rect = findWindowFrame(for: [fpid]) {
            return rect
        }
        // Fallback to running Antigravity window if present
        let agyPids = Set(
            NSWorkspace.shared.runningApplications
                .filter { $0.bundleIdentifier == "com.google.antigravity" || ($0.localizedName ?? "").lowercased() == "antigravity" }
                .map { $0.processIdentifier }
        )
        return findWindowFrame(for: agyPids)
    }

    private func positionPanel(initial: Bool) {
        guard !isDraggingPanel else { return }
        if let win = findTargetWindowFrame() {
            lastTargetFrame = win
            var x = win.midX + CGFloat(config.relCenterX) - panelW * 0.5
            var y = win.minY + CGFloat(config.offsetFromBottom)
            if let screen = NSScreen.screens.first(where: { $0.frame.intersects(win) }) ?? NSScreen.main {
                let sf = screen.frame
                x = max(sf.minX + 8, min(sf.maxX - panelW - 8, x))
                y = max(sf.minY + 8, min(sf.maxY - panelH - 8, y))
            }
            let cur = panel.frame.origin
            if initial || abs(cur.x - x) > 1.5 || abs(cur.y - y) > 1.5 {
                panel.setFrameOrigin(NSPoint(x: round(x), y: round(y)))
            }
        } else if initial, let sf = NSScreen.main?.visibleFrame {
            panel.setFrameOrigin(NSPoint(x: round(sf.midX - panelW * 0.5), y: round(sf.minY + 120)))
        }
    }

    private func updateWindowTracking() {
        if config.followMode != .always {
            positionPanel(initial: false)
        }
        let shouldShow = (config.followMode == .always) || (frontmostTargetPID() != nil) || (Date() < forceShowUntil)
        if shouldShow {
            if !panel.isVisible { panel.orderFrontRegardless() }
        } else if !isDraggingPanel && !isDraggingInWeb {
            if panel.isVisible { panel.orderOut(nil) }
        }
    }

    private func pollHookEvent() {
        guard webReady else { return }
        guard let attrs = try? FileManager.default.attributesOfItem(atPath: eventURL.path),
              let mdate = attrs[.modificationDate] as? Date else { return }
        let mtime = mdate.timeIntervalSince1970
        if mtime <= lastEventMtime { return }
        lastEventMtime = mtime

        guard let data = try? Data(contentsOf: eventURL),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let seq = (obj["seq"] as? NSNumber)?.int64Value,
              seq > lastEventSeq else { return }
        lastEventSeq = seq

        if let ts = (obj["ts"] as? NSNumber)?.doubleValue {
            if Date().timeIntervalSince1970 - (ts / 1000.0) > 15.0 { return }
        }
        if let coat = obj["coat"] as? String, coatItems[coat] != nil, coat != config.coat {
            applyCoatSelection(coat, notifyWeb: false)
        }
        if let label = obj["label"] as? String, !label.isEmpty {
            let src = (obj["source"] as? String).map { $0.uppercased() } ?? "AGENT"
            statusLabelItem.title = "\(src): \(label)"
        }
        if let jsonStr = String(data: data, encoding: .utf8) {
            evalJS("window.__catPet && window.__catPet.onAgyEvent(\(jsonStr))")
        }
    }

    private func evalJS(_ code: String) {
        webView.evaluateJavaScript(code, completionHandler: nil)
    }

    private func jsString(_ s: String) -> String {
        if let data = try? JSONSerialization.data(withJSONObject: [s]),
           let arr = String(data: data, encoding: .utf8),
           arr.count >= 2 {
            return String(arr.dropFirst().dropLast())
        }
        return "\"\""
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
