# Verification — 0.6.0 persistent calls

Actual installed Brave, two disposable profiles, synthetic microphone/camera,
local HTTPS video fixture and live public signaling:

- Automatic request, decline, retry, compare, approval and saved-device reconnect pass.
- Either participant selects a new video; full navigation, YouTube-style history
  navigation and returning to a previously selected video pass. Both call-engine
  document IDs remain unchanged, there are no additional connected events, and
  camera frames, enabled microphones and synchronized playback continue.
- Manual invitation/reply also passes full-page navigation without re-pairing.
- Missing-camera UI errors name the camera, preserve the enabled microphone,
  and allow a successful camera retry. Unit tests separately exercise actual
  engine capture failures, format fallback, failed replacement and late capture
  cancellation after leaving.
- Camera previews, chat, collapse/expand, play/pause/seek, activity tabs,
  reactions/GIFs, custom audio/GIF uploads, settings and explicit Leave pass.
- Connected layout has separate Watch & chat and Room details workspaces.
- Fresh installs retain empty names/library, distinct private keys, no trusted
  guests and disabled media controls. Successful runs report no page errors.

**102 unit tests pass:** 40 core, 21 sync, 6 media, 22 transport, 13 invitation.
Manifest, assets, CSP, UI wiring, syntax and patch-whitespace checks pass.

These are synthetic-device tests on one computer. They do not establish why a
particular physical camera failed, measure real voice quality, validate distant
networks/TURN, or verify logged-in Netflix/Hotstar. Network failures, browser
shutdown and extension reload can still interrupt a call; streaming-site login
and autoplay may require a local click.

Reproduce with installed Playwright and desktop Brave:

```sh
npm test
npm run check
python tests/fresh-install.py
python tests/sidebar.py
TOGETHER_PAIRING=manual python tests/sidebar.py
```

Profiles, certificates and fixture servers are temporary. Logs and screenshots
are written to ignored `test-results/`. Personal browser profiles are not used.

---

## Earlier verification — 0.5.0 invitations

The invitation flow was tested in actual installed Brave with disposable profiles
and the live public PeerServer, without using personal profiles or real capture
hardware. Existing sidebar tests still use fake audio/video and the local HTTPS
movie fixture.

- Occupied six-digit number: second host receives a different reserved number.
- Unapproved request: private room stays disconnected; doorbell has no media
  senders or received tracks; no private key grant before approval.
- Decline: guest stops and returns to setup; stale approvals are rejected.
- Verified approval: comparison values agree, grant arrives, separate private
  authenticated room connects, and short invitation locks.
- Locked code: another identically named requester is rejected without receiving
  the private key or disturbing the existing call.
- Two-profile sidebar: request/decline/retry/compare/approve, automatic video
  handoff, mic/camera, collapse, pause/seek, tabs, GIF/audio uploads, settings,
  disconnect and trusted-device reconnect all pass with no page errors.
- Manual private-key fallback: existing sidebar regression passes.

Unit coverage: 39 core + 16 sync + 22 transport + 13 invitation = **90 tests**.
New cases cover code normalization, refusal of 1–3 digit public codes, private-key
separation, certificate check binding, stale approvals, failed grants, locking,
invalid grant schemas, bounded collision retries and cancellation during setup.

Live admission test: `python tests/invites-browser.py` (Brave required).
UI tests: `python tests/sidebar.py`; manual: `TOGETHER_PAIRING=manual python tests/sidebar.py`.
Logs live in ignored `test-results/invites-live.log` and `sidebar-invites-final.log`.

This is an approval-based capability system, not account authentication or a formal
security audit. The initial certificate check depends on comparing it over a
trusted independent call. Previously shared private keys stay valid until rotated.
No promise is made about zero collisions, outages, guess attempts or denial-of-service;
collisions fail closed and are rerolled, and private access still needs approval.

## Previous version verification (historical)

# Verification — 0.4.0 sidebar

Tested in installed Brave 158.1.100.59 with two isolated temporary profiles, a
local HTTPS media fixture, live public rendezvous, and fake camera/microphone.
No personal browser profile or real capture device was used.

The new `tests/sidebar.py` invokes the actual toolbar action through DevTools:

- Embedded right sidebar; no extra popup window: passed.
- Guest starts on a different page, receives the video URL, opens that title,
  moves its sidebar, rejoins and plays automatically: passed.
- Both camera previews receive video; microphone tracks and chat work: passed.
- Collapse/header chevron and edge chevron preserve `performance.timeOrigin`,
  WebRTC connection and enabled mic/camera across hide/show: passed.
- Guest pause and host seek after collapsing/reopening: passed.
- Emoji overlay, GIF transfer and all activity tabs: passed.
- Settings open and close: passed.
- Custom GIF and WAV uploads persist via the extension worker: passed.
- Disconnect cleanup and page error checks: passed.

Brave denies direct IndexedDB access in some embedded extension frames. Library
storage now runs in the first-party extension worker, avoiding that failure.
Native sidebar close was separately probed and found to destroy its document;
the embedded implementation intentionally keeps its iframe mounted on collapse.

The 74 protocol/core/sync unit tests pass unchanged. Source/manifest/CSP/DOM wiring
checks pass. Screenshots and test logs are in ignored `test-results/`.

Automatic handoff requires a brief reconnect because a room iframe cannot survive
full-page navigation. Automatic session state restores the room in the target
page. Manual mode requires both people to open the same video before exchanging
invitations, and to pair again after a full page navigation. Native-video fullscreen
cannot host a DOM overlay; theater mode is the reliable sidebar view.

This does not certify paid-service player compatibility, device microphone quality,
or connections across restrictive remote networks. Browser permission prompts and
streaming-service login still apply. Reduced-motion preferences disable animations.

Run with development tooling:

```sh
TOGETHER_PAIRING=auto python tests/sidebar.py
TOGETHER_PAIRING=manual python tests/sidebar.py
```

The test defaults to installed Brave and falls back to Playwright Chromium for CI.
`tests/browser.py` forwards to the sidebar runner for compatibility.

## Earlier release investigation

# Verification — 0.3.0

Actual browser tests completed on 2026-11-28 using installed **Brave 158.1.100.59**
in isolated disposable `/tmp` profiles. Personal browser profiles and real
microphone/camera devices were not used.

## Confirmed failure and fix

The hosted PeerServer closed the guest WebSocket immediately after the old
custom OFFER payload. A live probe showed the same valid SDP was forwarded when
standard data-connection fields were supplied. The forwarded JSON also reordered
body fields; insertion-order JSON signatures would then fail verification.

Version 0.3.0 supplies the required PeerServer fields and signs a deterministic
sorted-key body. Regression tests cover both. The real-browser diagnostics now
pass local and automatic public-service pairing instead of timing out.

The initial seek failure was in the test fixture: its media response lacked byte
range support. A local HTTPS fixture now supports Range/206 and also catches
navigation in tabs created directly by the extension. No system DNS is modified;
only disposable browser profiles receive a host resolver rule and test certificate
exception. Production playback controls were not changed to hide the fixture bug.
Manual-pairing copy controls now stay disabled while a reply is being generated.

## Browser results

- Manual pairing in two separate Brave profiles: passed.
- Automatic pairing through the live public PeerServer: passed.
- Guest starts without a movie tab; host video opens, attaches and automatically
  starts the host’s already-playing video: passed. Guest-first startup with a
  two-second delay before hosting also passed, including saved-code reconnect.
- Bidirectional chat, host play, guest pause and host seek on real video elements:
  passed using the local HTTPS media fixture.
- Movie-overlay reactions and GIF transfer: passed.
- Soundboard WAV playback invoked on both peers: passed.
- Fake microphone/camera tracks in both directions and rendered camera frames:
  passed. No real microphone quality measurement was performed.
- Mute, disconnect and reconnect with the same saved code: passed.
- Browser page errors in successful runs: none.
- Browser diagnostics: actual synthetic audio/video packets in both directions,
  datachunk transfers and control messages: passed; live public pairing passed.

Unit checks on Playwright’s temporary Node runtime: **74 passed, none skipped**
(39 core, 16 synchronization, 19 transport). Manifest, CSP, DOM wiring and JS
syntax checks also pass. Screenshots and logs are under ignored `test-results/`.

Reproduce (development tools required):

```sh
python tests/browser.py
TOGETHER_PAIRING=auto python tests/browser.py
TOGETHER_PAIRING=auto TOGETHER_GUEST_FIRST=1 python tests/browser.py
```

The runner uses installed Brave by default, with a Chromium fallback for CI. It
uses fake device flags and a local HTTPS movie fixture. Production does not add
certificate exceptions or change DNS. Fixtures and browser profiles are removed
when each run ends.

These tests cover two profiles on the same computer, not two physical devices or
restrictive remote networks. Live YouTube playback, logged-in Netflix/Hotstar,
real-device voice quality, and TURN traversal remain separate acceptance checks.
Browser autoplay or login can still require a local click.

## Earlier investigation (historical)


## Run in the implementation environment

- Manifest, declared file paths, UI element wiring, bundled asset presence/limits,
  CSP and JavaScript syntax checked with Python and GJS/SpiderMonkey.
- 58 deterministic tests pass across core validation, timestamp/drift math,
  synchronization, buffering, shared controls, chunk reassembly, message limits,
  and datachannel backpressure.
- Eleven additional URL/WebCrypto cases exist for Node/browser execution. GJS
  lacks those web APIs and explicitly skips those two groups.

The environment has no Node runtime and prevents browser socket creation. Brave
startup failed before opening a page (setsockopt: Operation not permitted).
Therefore the UI has **not** been visually inspected in a running browser here,
and real WebRTC, microphones/cameras, public rendezvous, streaming services and
two-device latency/audio quality have **not** been verified here. Do not read a
passing source/unit check as an end-to-end compatibility claim.

## Browser automation supplied

`tests/browser.py` runs two independent unpacked installs in Playwright Chromium.
It uses actual content scripts on a routed YouTube-origin fixture, real local
WebRTC, and fake media devices. It checks manual pairing, both-direction chat,
host play, guest pause, seek, overlay reactions, GIF transfer, microphone and
camera tracks, mute and disconnect. It saves before/connected screenshots.

This runner has not been executed in the implementation environment. CI is
configured to run it when you push to GitHub. It does not validate the public
PeerServer deployment, real media quality, distant networks, or logged-in players.

## Two-device acceptance checklist

1. Install the same ZIP on two desktop Brave browsers on different connections.
2. Create/share a code and connect as host/friend with automatic pairing. Test
   both host-first and guest-first startup. Reload/rejoin with the same code.
3. Open the same YouTube video, attach both tabs, and click play locally once.
   Check play/pause/seek/rate changes in both directions. Try simultaneous controls.
   Confirm different videos show a mismatch instead of seeking an unrelated video.
4. Confirm both voices are clear with headphones. Check speaking indicators,
   mute, deafen, push-to-talk, microphone switching, incoming audio unlock,
   volume settings, and movie ducking/restore. Measure perceived delay on your
   actual networks; no latency target has been verified yet.
5. Toggle both cameras several times after pairing, and enable a camera before
   pairing. Check self preview, friend picture-in-picture, and voice under load.
6. Send chat, each emoji, built-in sounds, a short uploaded clip, built-in GIF,
   uploaded GIF and direct GIF URL. Verify movie overlays in theater/fullscreen
   modes; native-video fullscreen may hide overlays.
7. Temporarily disconnect one network. Check reconnect, no duplicated audio,
   and no stale playback commands. Force a buffer stall: both pause and resume
   only when ready. A manual pause should cancel automatic resume.
8. Test manual invitation/reply with the public signaling service unavailable.
   Test wrong-code/tampered tokens, then correct tokens. Re-pair after reconnect.
9. If needed, test a configured TURN relay on a restrictive network. Confirm
   the footer reports relaying when a selected ICE candidate is relay type.
10. Test Netflix and Hotstar/JioHotstar with legitimate access on both devices:
    play/pause/seek, episode changes, intro skip, ads, DRM errors, and player updates.
    Those adapters remain experimental until this passes.
11. Leave/close both rooms: mic/camera indicators should turn off and any ducked
    movie volume should restore. Close the movie tab and check the attachment UI.
12. Replace files with an updated ZIP, reload the extension and refresh video tabs;
    confirm code and local library persist in the same profile/path.

## Version 0.2.0

Adds already-open datachannel authentication and hello retries, persistent pairing
errors and staged connection logs, automatic host attachment and guest URL following,
and a larger-type simplified room interface. The new regression checks that an
already-open channel sends its authentication hello. These changes have source/unit
verification; the reported two-device failure has not been reproduced in a running
browser here, so its underlying cause is not confirmed or claimed resolved.

## Version 0.2.1 — connection investigation

The implementation environment was retested: socket.socket()/bind is denied with
PermissionError, and Brave again crashes during Crashpad socket initialization.
No browser or live-server success is claimed.

66 local tests pass when the transport suite is run with the test-only GLib
SHA-256/HMAC bridge (`gjs -m tests/native-crypto.gjs.js`), plus the core and sync
suites. Six URL cases remain skipped in GJS. The transport tests now include
mutual authentication and message exchange between two simulated datachannels
through the production handshake; this is a state-machine test, not real WebRTC.

The extension includes diagnostics.html, a user-triggered real-browser runner.
It tests actual local WebRTC, authentication, bidirectional data and synthetic
media packets, then public-service automatic pairing using two temporary peers.
It is unexecuted here. It does not validate real streaming-site playback. Reports
contain stages/errors and the browser version; they omit room codes, SDP, messages
and media. Public signaling still sees the test peers’ connectivity metadata.

Missing ICE candidates and disconnected signaling sends now fail explicitly.
Unsuccessful signaling startup is bounded to three attempts; established calls
remain alive independently. The user-reported two-device failure is still not
reproduced here. A diagnostic report is needed to identify its failing stage.
