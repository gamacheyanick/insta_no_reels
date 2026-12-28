"""Prints the SideStore source (apps.json) for an .ipa.

Everything is read from the app itself: SideStore refuses an app whose
version or permissions differ from what its source says.
Format: https://faq.altstore.io/developers/make-a-source
No marketplaceID or buildVersion: with those SideStore takes it for a
notarized source and won't add it.
"""
import datetime
import json
import os
import plistlib
import sys
import zipfile

ipa, repo = sys.argv[1:3]
with zipfile.ZipFile(ipa) as archive:
    name = next(n for n in archive.namelist() if n.count("/") == 2 and n.endswith(".app/Info.plist"))
    info = plistlib.loads(archive.read(name))

version = info["CFBundleShortVersionString"]
icon = f"https://raw.githubusercontent.com/{repo}/main/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon.png"
app = {
    "name": info["CFBundleDisplayName"],
    "bundleIdentifier": info["CFBundleIdentifier"],
    "developerName": repo.split("/")[0],
    "subtitle": "Instagram without the reels.",
    "localizedDescription": "Your feed, stories and messages. No reels, ads or suggestions.",
    "iconURL": icon,
    "tintColor": "#d62976",
    "category": "social",
    "versions": [
        {
            "version": version,
            "date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "downloadURL": f"https://github.com/{repo}/releases/download/v{version}/InstaNoReels.ipa",
            "size": os.path.getsize(ipa),
            "minOSVersion": info["MinimumOSVersion"],
        }
    ],
    "appPermissions": {
        "entitlements": [],
        "privacy": {key: value for key, value in sorted(info.items()) if key.endswith("UsageDescription")},
    },
}
print(json.dumps({"name": "InstaNoReels", "subtitle": app["subtitle"], "iconURL": icon, "website": f"https://github.com/{repo}", "tintColor": "#d62976", "apps": [app], "news": []}, indent=2))
