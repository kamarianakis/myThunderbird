# Betterbird Link Helper

Makes **links to single emails** work everywhere on the Mac. Right-click an email in Betterbird (or Thunderbird),
choose **Copy Message Link**, and paste the link into Things, Obsidian, Notes or a calendar event. Clicking it later
opens that email in Betterbird.

## Why it is needed

*Copy Message Link* copies a `mid:` link (RFC 2392): `mid:` followed by the email's Message-ID, a permanent ID that
the sender's mail server gives every email. The link keeps working after you archive the email or move it to
another folder or account. Betterbird can open such links, but it does not tell macOS that `mid:` links belong to
it (it only claims `mailto:`, `news:` and `feed:`), so clicking one anywhere else did nothing.

This helper is a tiny app without a window or Dock icon. It claims `mid:` links. When you click one, macOS starts
the helper, the helper hands the link to Betterbird (starting Betterbird if needed) and quits. Betterbird then
searches its folders for the Message-ID and shows the email, or says that it cannot find it.

## Install

Needs the Xcode Command Line Tools (`xcode-select --install`) for `swiftc`.

```bash
./install.sh      # builds, copies the app to ~/Applications and makes it the handler for mid: links
```

The script ends with the status: which mail app gets the links, and that `mid:` links now open with the helper.

## Better links: Manos Copy Link

Betterbird's own link looks like `mid:abc@host.example`, and apps such as Things take everything after `mid:` for
an email address. The [Manos Copy Link](../manos-copy-link/) add-on copies `mid://abc%40host%2Eexample` instead
(<kbd>Shift</kbd>+<kbd>L</kbd>; <kbd>L</kbd> gives `[Subject](mid://…)` for Markdown apps), which every app
treats as one link. The helper accepts both forms.

## Try it

1. In Betterbird, press <kbd>L</kbd> or <kbd>Shift</kbd>+<kbd>L</kbd> on an email (with Manos Copy Link), or right-click it →
   **Copy Message Link**.
2. Paste it where you want it and click it. Apps that understand Markdown (Obsidian, the notes of a Things to-do)
   take it as `[email](mid:…)`; in other apps paste it as a link (for example *Edit → Add Link* in Notes).

The email opens in Betterbird. From the Terminal, `open 'mid:<message-id>'` does the same.

## Options

Run the executable inside the app, e.g.
`~/Applications/Betterbird\ Link\ Helper.app/Contents/MacOS/BetterbirdLinkHelper --status`:

| Option | What it does |
|--------|--------------|
| `--status` | Shows the mail app, which app opens `mid:` links, and the log file. |
| `--register` | Makes the helper the handler for `mid:` links again (if another app took them over). |
| `--target <bundle id>` | Sends links to another app, e.g. `org.mozilla.thunderbird`. Default `eu.betterbird.betterbird`. |
| `--open <link> …` | Passes links on, as a click would. |
| `--normalize <link>` | Prints the link as it would be passed on. |

Double-clicking the app shows the same status in a small window.

## Details

* Links are cleaned up before they are passed on: `mid:<id>`, `mid://id` and percent-encoded forms such as
  `mid:id%40host` (some apps encode the `@`) all become `mid:id`.
* Betterbird searches the account you are looking at first, then all others. With many folders this can take a
  moment, and Betterbird does not respond during the search.
* If the same email exists twice (for example a copy in another account), the link opens one of them.
* Every link is written to `~/Library/Logs/Betterbird Link Helper.log` (it starts over at 256 KB), which shows
  whether a click reached the helper.
* Whether a pasted `mid:` link is clickable depends on the app: some only turn `http:` links into links by
  themselves, and Notion and some web apps may refuse `mid:` links altogether.

## Uninstall

```bash
./uninstall.sh
```

## Files

| File | |
|------|--|
| `src/main.swift` | the whole helper |
| `Info.plist` | app name, bundle id `local.manos.betterbird-link-helper`, and the `mid` URL scheme |
| `build.sh` | builds `build/Betterbird Link Helper.app` (ad-hoc signed) |
| `install.sh`, `uninstall.sh` | install in / remove from `~/Applications` and register with macOS |
