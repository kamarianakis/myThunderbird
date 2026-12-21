// Betterbird Link Helper
//
// Opens `mid:` links in Betterbird. A `mid:` link (RFC 2392) names one email by its
// Message-ID. Betterbird and Thunderbird copy such a link with "Copy Message Link" and can
// open it, but they do not register the `mid:` scheme with macOS, so clicking the link in
// Things, Obsidian, Notes or a browser does nothing. This app claims the scheme and hands
// each link to Betterbird, which looks the message up in all its accounts and shows it.
//
// It has no window and no Dock icon, and it quits as soon as the link is passed on.
// Run the executable with --help for the command-line options.

import AppKit

let linkScheme = "mid"
let defaultTarget = "eu.betterbird.betterbird"
let helperName = "Betterbird Link Helper"
let logFile = URL(fileURLWithPath: NSHomeDirectory())
    .appendingPathComponent("Library/Logs/\(helperName).log")

let usage = """
    \(helperName): opens mid: message links in your mail app.

    Clicking a mid: link starts the helper by itself. Options when you run the executable:
      --register            make this helper the app that opens mid: links
      --status              show the mail app, the current mid: handler and the log file
      --target <bundle id>  send links to another app, e.g. org.mozilla.thunderbird
                            (default: \(defaultTarget))
      --open <link> ...     pass links on, as a click would
      --normalize <link>    print the link as it would be passed on
    """

// MARK: - Settings and log

/// Bundle id of the mail app that receives the links.
func targetBundleID() -> String {
    let value = UserDefaults.standard.string(forKey: "TargetBundleID")?
        .trimmingCharacters(in: .whitespaces) ?? ""
    return value.isEmpty ? defaultTarget : value
}

func log(_ message: String) {
    let fm = FileManager.default
    let line = Data("\(ISO8601DateFormatter().string(from: Date())) \(message)\n".utf8)
    // Keep the log small: start over once it passes 256 KB.
    if let size = (try? fm.attributesOfItem(atPath: logFile.path))?[.size] as? Int, size > 256 * 1024 {
        try? fm.removeItem(at: logFile)
    }
    if let handle = try? FileHandle(forWritingTo: logFile) {
        defer { try? handle.close() }
        _ = try? handle.seekToEnd()
        try? handle.write(contentsOf: line)
    } else {
        try? fm.createDirectory(at: logFile.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? line.write(to: logFile)
    }
}

/// Shows a message: an alert when running as an app, a line on stdout on the command line.
func tell(_ title: String, _ text: String) {
    guard NSApp != nil else {
        print("\(title): \(text)")
        return
    }
    if #available(macOS 14, *) { NSApp.activate() } else { NSApp.activate(ignoringOtherApps: true) }
    let alert = NSAlert()
    alert.messageText = title
    alert.informativeText = text
    alert.runModal()
}

// MARK: - Links

/// Turns what the clicked app sent into `mid:<message-id>`, or nil if it is not a message link.
/// Accepts `mid:id`, `mid://id`, `mid:<id>` and percent-encoded forms such as `mid:id%40host`.
func normalize(_ raw: String) -> String? {
    var rest = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    let prefix = linkScheme + ":"
    guard rest.lowercased().hasPrefix(prefix) else { return nil }
    rest.removeFirst(prefix.count)
    while rest.hasPrefix("/") { rest.removeFirst() }
    rest = (rest.removingPercentEncoding ?? rest).trimmingCharacters(in: .whitespaces)
    if rest.hasPrefix("<"), rest.hasSuffix(">") { rest = String(rest.dropFirst().dropLast()) }
    guard !rest.isEmpty, !rest.contains(where: { $0.isWhitespace || $0 == "<" || $0 == ">" }) else {
        return nil
    }
    return prefix + rest
}

/// Hands one link to the mail app with `open -b`, which also starts the app if it is not running.
/// The mail app does the rest: Betterbird searches its folders for the Message-ID and shows the
/// message, or says it could not find it.
@discardableResult
func forward(_ raw: String) -> Bool {
    guard let link = normalize(raw) else {
        log("ignored, not a message link: \(raw)")
        return false
    }
    let target = targetBundleID()
    guard NSWorkspace.shared.urlForApplication(withBundleIdentifier: target) != nil else {
        log("error: no app with bundle id \(target)")
        tell("Mail app not found",
             "No installed app has the bundle id \(target), so the message link could not be opened.")
        return false
    }
    let open = Process()
    open.executableURL = URL(fileURLWithPath: "/usr/bin/open")
    open.arguments = ["-b", target, link]
    do {
        try open.run()
        open.waitUntilExit()
    } catch {
        log("error: could not run open: \(error.localizedDescription)")
        return false
    }
    guard open.terminationStatus == 0 else {
        log("error: open exited with \(open.terminationStatus) for \(link)")
        return false
    }
    log("opened \(link) in \(target)")
    return true
}

func statusText() -> String {
    let target = targetBundleID()
    let targetApp = NSWorkspace.shared.urlForApplication(withBundleIdentifier: target)
    let handler = URL(string: "\(linkScheme):test@example.invalid")
        .flatMap { NSWorkspace.shared.urlForApplication(toOpen: $0) }
    var lines = [
        "Mail app: " + (targetApp.map { "\($0.path) (\(target))" } ?? "not found (\(target))"),
    ]
    if let handler {
        if handler.standardizedFileURL.path == Bundle.main.bundleURL.standardizedFileURL.path {
            lines.append("mid: links open with this helper (\(handler.path)).")
        } else {
            lines.append("mid: links open with \(handler.path), not this helper. Run it with --register.")
        }
    } else {
        lines.append("No app opens mid: links yet. Run the helper with --register.")
    }
    lines.append("Log: \(logFile.path)")
    return lines.joined(separator: "\n")
}

// MARK: - Command line

func runCommand(_ command: String, _ rest: [String]) -> Int32 {
    switch command {
    case "--register":
        guard let me = Bundle.main.bundleIdentifier else {
            print("Run this from inside the installed .app (Contents/MacOS), not as a loose binary.")
            return 1
        }
        let status = LSSetDefaultHandlerForURLScheme(linkScheme as CFString, me as CFString)
        guard status == noErr else {
            print("Could not make \(me) the handler for \(linkScheme): links (error \(status)).")
            return 1
        }
        print("\(linkScheme): links now open with \(Bundle.main.bundlePath).")
        return 0
    case "--status":
        print(statusText())
        return 0
    case "--target":
        guard let id = rest.first, !id.isEmpty else {
            print("Usage: --target <bundle id>, e.g. \(defaultTarget) or org.mozilla.thunderbird")
            return 2
        }
        UserDefaults.standard.set(id, forKey: "TargetBundleID")
        UserDefaults.standard.synchronize()
        print("Links will go to \(id).")
        return 0
    case "--normalize":
        for raw in rest { print(normalize(raw) ?? "(not a message link)") }
        return 0
    case "--open":
        var ok = !rest.isEmpty
        for raw in rest { ok = forward(raw) && ok }
        return ok ? 0 : 1
    case "--help", "-h":
        print(usage)
        return 0
    default:
        print(usage)
        return 2
    }
}

// MARK: - App (started by macOS when a mid: link is clicked)

final class HelperDelegate: NSObject, NSApplicationDelegate {
    private var receivedLink = false

    func applicationWillFinishLaunching(_ notification: Notification) {
        NSAppleEventManager.shared().setEventHandler(
            self,
            andSelector: #selector(handleGetURL(_:withReply:)),
            forEventClass: AEEventClass(kInternetEventClass),
            andEventID: AEEventID(kAEGetURL))
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // A link arrives right after launch. If none does, the helper was opened by hand.
        perform(#selector(explainIfOpenedByHand), with: nil, afterDelay: 1.5)
    }

    @objc func handleGetURL(_ event: NSAppleEventDescriptor, withReply reply: NSAppleEventDescriptor) {
        receivedLink = true
        if let raw = event.paramDescriptor(forKeyword: AEKeyword(keyDirectObject))?.stringValue {
            forward(raw)
        } else {
            log("ignored a link event without a link")
        }
        // Quit once no further link has come in for a moment.
        NSObject.cancelPreviousPerformRequests(withTarget: self, selector: #selector(quit), object: nil)
        perform(#selector(quit), with: nil, afterDelay: 0.5)
    }

    @objc func explainIfOpenedByHand() {
        guard !receivedLink else { return }
        tell(helperName, """
            Message links (mid:, from Copy Message Link) open in your mail app through this helper. \
            It has no window: it runs for a moment each time you click such a link.

            \(statusText())
            """)
        quit()
    }

    @objc func quit() {
        NSApp.terminate(nil)
    }
}

let arguments = Array(CommandLine.arguments.dropFirst())
if let command = arguments.first, command.hasPrefix("-"), !command.hasPrefix("-psn") {
    exit(runCommand(command, Array(arguments.dropFirst())))
}

let app = NSApplication.shared
let delegate = HelperDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
