# InstaNoReels

Instagram for your own iPhone, without the parts that keep you scrolling. It
opens the real instagram.com with your account, inside an app that feels like
the Instagram app.

**Gone:** the Reels tab, reels in the feed, ads, story ads, suggested posts and
accounts, Explore, hashtag and place results, "open the app" nags.

**Still there:** the feed (people you follow only, newest first), stories,
messages, posting, search for people, profiles, activity, several accounts.

- **Tabs** stay loaded, and posts and profiles open on top of the feed, so you
  come back to exactly where you were.
- **Stories** play in Instagram's own web player, with its replies and likes.
  Tap, hold and swipe work as you'd expect; swipe down to close.
- **The counter** next to the heart is minutes and posts this sitting. It turns
  red after 15 posts. A daily limit is in the menu (tap "Instagram" at the top).
- **Message notifications** are checked every minute while the app is open. In
  the background iOS decides when, so they can be hours late. Keep the official
  app if you need them instantly.

## Install

You need a computer once, a cable once, and Wi-Fi. Follow the official
[SideStore guide](https://docs.sidestore.io/docs/installation/prerequisites) if
a screen looks different from this.

**1. On the computer (Windows)**

1. Install [iTunes from Apple](https://www.apple.com/itunes/download/win64), then
   [iloader](https://github.com/nab138/iloader/releases/latest/download/iloader-windows-x64.msi).
2. Plug in the iPhone and tap Trust.
3. In iloader: sign in with your Apple ID, pick the iPhone, choose
   **Install SideStore (Stable)**. On iOS 26.4 or later, if refreshing fails with
   error 27, SideStore's docs say to use the nightly version.

**2. On the iPhone**

1. Install **LocalDevVPN** from the App Store, open it and connect. It only talks
   to your own phone.
2. Settings → General → VPN & Device Management → your Apple ID → Trust.
3. Settings → Privacy & Security → Developer Mode → on. The phone restarts.
4. Open SideStore, sign in with the same Apple ID, go to **My Apps** and tap
   **7 DAYS** next to SideStore. Do this before installing anything else.

**3. Add this app**

In SideStore open **Sources**, tap **+** and paste:

```
https://github.com/gamacheyanick/insta_no_reels/releases/latest/download/apps.json
```

Then install InstaNoReels from it. New versions appear in SideStore as an
**Update** button, so there are no more files to download.

## Stop it expiring after 7 days

Apple makes every app installed with a free Apple ID stop opening after 7 days.
SideStore resets that clock, but only when Wi-Fi **and** LocalDevVPN are on. If
the VPN was off all week, nothing refreshed, and the app died.

Let the phone do it every day:

1. Open **Shortcuts** → **+**, and add these actions in order: LocalDevVPN's
   **Start**, then SideStore's **Refresh All Apps**.
2. Run it once by hand, and check SideStore shows 7 days for both apps.
3. **Automation** tab → **+** → Time of Day → a time you're home on Wi-Fi → Daily
   → **Run Immediately** → pick that shortcut.

As a backup the app reminds you every 5 days (you can turn that off in its menu).

| If | Then |
|---|---|
| "No Wi-Fi or VPN" when refreshing | Turn on Wi-Fi and LocalDevVPN, turn off any ad-blocking DNS, restart SideStore |
| Still failing, often after an iOS update | The pairing file expired: plug into the computer, iloader → **Manage Pairing File** → **Place** next to SideStore ([guide](https://docs.sidestore.io/docs/advanced/pairing-file)) |
| The app no longer opens | Don't delete it. Refresh it in SideStore and your logins are still there |
| "Maximum apps" | A free Apple ID allows 3 at a time, counting SideStore |

## When Instagram changes something

Tap "Instagram" at the top → **Copy debug log**, and use it to work out what
changed. The page code never relies on Instagram's class names, only on
addresses, accessibility labels, visible words and the shape of its data.

| File | What it does |
|---|---|
| `Resources/Web/core.js` | Blocking, cleaning feed and search data, shared helpers |
| `Resources/Web/home.js` | Header, story row, feed clean-up, post counter |
| `Resources/Web/stories.js` | Drives Instagram's story player |
| `Resources/Web/messages.js` | Disappearing photos, notes row |
| `Sources/Browser/` | Tabs, the page on top, story gestures, crash and offline recovery |

## Testing

Every push runs both sets of tests on GitHub, against a stand-in for
instagram.com (`Tests/mock`), and saves screenshots from iOS 18 and iOS 26. It
can't prove that Instagram itself hasn't changed.

```bash
node Tests/web/run.js
```

Pushing to `main` also publishes a release, which is what SideStore offers as an
update. The first version of the app is on the `legacy-v1` branch.

For personal use with your own account. Changing how Instagram works is against
its terms, so there's some risk to the account, and it can't go on the App Store.
