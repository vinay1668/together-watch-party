# Architecture

The toolbar service worker injects `dock.js`, an isolated shadow-root sidebar host,
into the selected supported video tab. Its extension-origin iframe runs room.html,
which owns the WebRTC connection and opt-in media. Collapse slides the same iframe
out of view; it does not unload or recreate it. The host restores the page margin
when collapsed or removed. Global host permissions are limited to the four
supported streaming domains, so worker injection also works after navigation.

Brave may deny third-party-frame IndexedDB access. `library.js` uses typed runtime
messages to the worker; `library-store.js` owns IndexedDB in that first-party
extension context. Requests are restricted to extension-origin callers and uploads
are validated again before storing.

`chrome.storage.session` tracks the single owning tab, whether the room is running,
and previously enabled media. Guest auto-follow transfers ownership to the new
video tab and reconnects there. Full page reload restores the same session; closing
the owning tab clears it. Manual mode requires same-title setup before pairing.
An unsupported-page toolbar action opens a normal setup tab, never a dialog.

```mermaid
flowchart LR
  A[Your streaming tab] <--> B[Your room window]
  B <--> |Encrypted WebRTC: audio / camera / ordered data| C[Friend's room window]
  C <--> D[Friend's streaming tab]
  E[Public PeerServer rendezvous] -. signed SDP .-> B
  E -. signed SDP .-> C
  F[STUN, optional TURN] -. network traversal .-> B
  F -. network traversal .-> C
```

## Pairing and authentication

Room codes hold 128 random bits. A domain-separated SHA-256 hash produces a stable
host address. The friend uses an ephemeral random rendezvous ID. The code itself
is never sent to PeerServer. A small first-party adapter supplies PeerServer-compatible data-connection fields
(type, connectionId, label, SDP, serialization) over its WebSocket routing protocol
(OPEN / OFFER / ANSWER / HEARTBEAT), with Together’s signed envelope alongside.
No PeerJS client library is bundled. Application authentication and messages are
Together-specific.

The SDP envelope includes version, session nonce, room address, sender, description
type, and SDP. HMAC-SHA256 authenticates the body with the shared room secret using sorted field names, so relay JSON reserialization cannot invalidate signatures. Signaling service operators can observe SDP/IP connectivity metadata but
cannot produce a new valid invitation without that secret. The data channel then
performs a mutual challenge/response bound to both peers' DTLS certificate
fingerprints before application messages are accepted.

Manual mode encodes the same signed offer/answer envelope for copy/paste. Both
paths gather candidates before sending SDP; no public signaling service is needed
for manual mode. Manual invitations need to be regenerated when reconnecting.

One PC bundles audio, video, and an ordered reliable datachannel. Audio and video
transceivers are negotiated up front; capture is opt-in and tracks are attached
or removed using replaceTrack. This avoids camera-toggle renegotiation races.
Incoming media tracks are explicitly assembled into a MediaStream because
transceiver-created remote tracks need not include an associated stream.

Public rendezvous outages do not intentionally stop an existing connected call.
Disconnected guests retry the host. There is one host and one friend; an active
connection cannot admit a third participant. A room address in use reports a
hosting conflict. No external JavaScript or third-party production dependencies
are loaded.

## Synchronization

The host computer orders commands from either participant. Each committed change
gets a monotonically increasing sequence number. Guests discard older sequences.
The host sends a heartbeat every 1.5 seconds. Peer ping/pong estimates RTT and clock
offset every three seconds. Positions are projected to the present using rate and
sample timestamp before comparing them.

Differences above 700 ms, mismatched pause state, or mismatched speed trigger a
seek/play/pause correction. Smaller drift is left alone to avoid constant seeking.
This is approximate synchronization, not sample-accurate or frame-locked playback.
Browser and network limitations determine the practical delay.

Remote commands suppress their resulting local events briefly. A pointer or key
interaction clears suppression so genuine user controls can take priority. Content
identity must match before controls are applied. Each service currently uses an
accessible top-frame HTMLMediaElement adapter, with different content-ID rules.
Protected player internals are neither accessed nor bypassed. Adapters may need
service-specific changes after actual logged-in testing.

Buffering players report readiness to the host. The room pauses until both are
ready. An explicit user pause cancels automatic resume. Live timelines are refused.

## Media and interaction

Voice requests mono, 48 kHz, interactive latency, echo cancellation, noise
suppression and automatic gain control; Opus is preferred with a 64 kbps target
cap. Actual settings depend on browser/device support. Video is capped at 640×360,
20 fps capture and 450 kbps sending. Camera is opt-in, with no screen capture.

Web Audio analyses levels for speaking indicators. The microphone source is never
connected to local speakers. Friend audio is played once through a dedicated
audio element; camera previews are muted to avoid double playback. Deafen mutes
incoming audio, outgoing microphone, and soundboard. Optional ducking lowers only
the local movie volume while the friend speaks; a short lease restores it if the
room process disappears.

All application messages use schema validation and plain text DOM construction.
Remote clips/GIF uploads have strict type/size limits. Larger messages are split
into 12 KB chunks, bounded on receive, expired after 15 seconds, and throttled by
datachannel bufferedAmount. Soundboard sends are rate-limited and playback stops
after twelve seconds. Original PCM effects and GIFs ship with the extension.

## References

- [WebRTC connections and signaling](https://webrtc.org/getting-started/peer-connections)
- [TURN and network restrictions](https://webrtc.org/getting-started/turn-server)
- [PeerServer WebSocket protocol source](https://github.com/peers/peerjs-server/tree/master/src/services/webSocketServer)
- [PeerServer message forwarding](https://github.com/peers/peerjs-server/tree/master/src/messageHandler/handlers/transmission)
- [Browser media controls](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement)
- [Extension content script isolation](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)
