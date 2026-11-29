# Together — watch party with voice, camera & six-digit invites

A free, open-source browser extension for watching videos with a friend. Shared
play/pause/seek, voice chat, optional camera, GIFs, reactions and a soundboard live
in a collapsible sidebar beside your video.

**No extension subscription. No account signup. No backend for you to deploy.**
Automatic pairing uses public PeerServer and STUN infrastructure; restrictive
networks may require a separately configured TURN relay.

[Install](#install-in-two-minutes) · [How to join](#start-a-watch-party) ·
[Privacy](docs/PRIVACY.md) · [Security model](docs/INVITATIONS.md) ·
[Contribute](CONTRIBUTING.md) · [MIT license](LICENSE)

## Install in two minutes

**Desktop Brave is tested. Chromium-based browser support may vary.** There is no
Chrome Web Store listing; install the unpacked extension on both devices.

1. Open **Releases** on this repository and download `together-0.6.0.zip` from the
   latest release's **Assets**. Extract it into a permanent folder.
2. In Brave, open `brave://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and choose the extracted **Together** folder containing
   `manifest.json`. Select that folder, not the ZIP or its parent directory.
4. Pin Together's toolbar icon. Open a video, then click the icon to reveal the
   right-hand sidebar. The chevron collapses it while voice and sync keep running.

**Installing from source?** Choose this repository's **`extension/`** folder in
step 3. No build or dependency installation is needed to use the extension.

A new installation generates its own private invitation and starts with an empty
name, no approved guests, no uploaded library, and microphone/camera off. Nothing
is connected to the developer's profile or room.

## Start a watch party

1. **Host:** open a video, choose **I'm hosting**, and start the room. Wait for the
   reserved six-digit number, then read it to your friend.
2. **Guest:** choose **I'm joining**, enter those six digits, and request entry.
3. Compare the displayed connection check over your existing call. Names can be
   copied; approve only if the check values match.
4. Host checks the comparison box and clicks **Approve friend**. The guest's video
   opens and syncs automatically. Enable voice and camera when you want them.

The six digits locate a waiting room; they are **not** a password. The random
private-room key stays separate. Requests get no private key, movie URL, private
chat, microphone or camera before approval. Direct requests can expose display
names and network metadata. Occupied numbers are replaced automatically, and
invitations lock after approval. Previously approved devices can reconnect using
saved private invitations. **New private room** revokes those saved invitations.

Either person can select another supported video; the other tab follows while
voice, camera and chat stay in the same call. Once connected, **Watch & chat**
focuses on cameras and messages. **Room** holds invitations and diagnostics.
Use **Leave** in Room to end the call: closing a video tab keeps it active.
Camera settings offer a device selector, and camera failures do not mute voice.

See the [step-by-step guide](docs/INSTALL.md) for updates, permissions, manual
pairing, fullscreen behavior and troubleshooting.

## Features

| Watch together | Talk and react |
| --- | --- |
| Shared play, pause, seek and playback rate | Opus-preferred voice with echo cancellation and noise suppression |
| Automatic video opening and drift correction | Optional camera, self preview and floating friend camera |
| Pause while buffering; automatic reconnect | Mute, deafen, push-to-talk and microphone selection |
| Six-digit requests with host approval | Chat, floating emojis and animated GIF stickers |
| Collapsible bright sidebar; reduced-motion support | Original soundboard and your own short clips |
| Manual pairing and optional TURN configuration | Local GIF/audio library and adjustable volumes |

All production code and original assets ship locally. No remotely hosted scripts,
analytics SDKs, runtime npm dependencies, or GIF-service API keys are required.

## Compatibility and limits

| Player / environment | Status |
| --- | --- |
| Desktop Brave | Automated tests in two isolated profiles pass |
| YouTube | Sidebar loads on the public site; sync is tested on a controlled HTTPS media fixture |
| Netflix, Hotstar, JioHotstar | Adapters included; logged-in playback remains experimental |
| Native mobile apps, cross-origin iframe players, live streams | Not supported |

Each person streams their own copy and needs access to the same title. Together
controls players; it does not share subscriptions, redistribute films or bypass
DRM. Different ads, episode editions and player changes can affect sync. Login and
autoplay restrictions can require a local click. Native fullscreen video cannot
show a DOM sidebar; theater mode works best. Video navigation keeps the existing call alive.

Direct WebRTC connections do not work on every network. Public signaling can be
unavailable, and there is no supplied TURN relay. Voice quality depends on devices
and network conditions; no measured latency or audio-quality guarantee is made.

## Privacy and safety

- Fresh installs have no personal data or preconfigured room credentials.
- Private invitations, settings and uploads stay in the local browser profile.
- Chat is session-only; no call recording or analytics is implemented.
- WebRTC encrypts connections. Public signaling and STUN see connection metadata;
  direct peers may learn each other's IP addresses, including during requests.
- Short-code guessing does not replace host approval. Compare the check through
  an independent trusted call; this is not account authentication or a formal
  security audit. Public-number abuse and denial-of-service remain possible.
- Remote GIF links contact their image providers. Upload GIFs to send bytes over
  your peer connection instead.

Read [privacy and permissions](docs/PRIVACY.md), [invitation security](docs/INVITATIONS.md)
and the [security reporting guidance](SECURITY.md). Never post room keys, invite
messages, TURN credentials or personal browser logs in public issues.

## Development

Use Node 22+ and Python 3. The extension itself needs no build step.

```sh
npm test          # 90 unit tests
npm run check     # manifest, assets, UI wiring, CSP and JavaScript syntax
npm run package   # dist/together-<version>.zip
```

Browser tests use disposable profiles, a local HTTPS movie fixture and fake
microphone/camera devices. They never require your personal browser profile.

```sh
python3 -m venv .venv
.venv/bin/pip install playwright
.venv/bin/python -m playwright install chromium
.venv/bin/python tests/fresh-install.py
.venv/bin/python tests/sidebar.py
TOGETHER_PAIRING=manual .venv/bin/python tests/sidebar.py
```

The runner uses installed Brave or Playwright Chromium. Automatic admission tests
contact the live public rendezvous service; manual tests avoid that service.
OpenSSL is required to create the temporary HTTPS fixture certificate. Test-only
resolver/certificate flags apply to disposable profiles, not production installs.

[Architecture](docs/ARCHITECTURE.md) · [Verification and limitations](docs/VERIFICATION.md)

## Help improve Together

Useful contributions include real-browser compatibility reports, accessibility
improvements, clearer onboarding and service-specific player fixes. Start with
[CONTRIBUTING.md](CONTRIBUTING.md). Bug reports should include browser/extension
versions and reproduction steps with private details removed.

If Together helps your movie nights, sharing it with a friend or starring the
repository helps others discover it. No affiliation with Teleparty, Discord,
YouTube, Netflix, Hotstar or their owners is implied.
