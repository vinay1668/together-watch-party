# Privacy and permissions

- No analytics, account, database backend, conversation upload, recording, or
  streaming-service cookie access is implemented.
- Names, permanent room code, role, volume and optional relay credentials are
  stored in the local browser profile using chrome.storage.local. These are not
  included in the source tree or distribution ZIP. Local storage is not an
  encrypted credential vault.
- Uploaded GIFs and sound clips remain in local IndexedDB until you remove them
  or uninstall the extension. Chat history exists only in the open room page and
  is capped to 150 rendered entries.
- The other peer receives messages, reactions and player state (including title,
  URL, timestamps and content ID) when connected. Microphone and camera capture
  require the corresponding explicit control and browser permission.
- The public rendezvous service sees the stable hashed room address, ephemeral
  guest address, IP addresses, SDP and connection metadata. STUN sees your network
  address. Direct WebRTC peers can learn each other's network addresses. Optional
  TURN operators see traffic metadata and relay encrypted packets.
- WebRTC encrypts media and data in transit. Signed signaling and mutual HMAC
  authentication use your room secret. Keep the code private and regenerate it
  to revoke someone who knows it. There is no identity or account recovery system.
- Direct HTTPS GIF links load images from their respective remote providers with
  no-referrer. Those providers see image requests and IP addresses. Uploading a
  GIF shares bytes through WebRTC instead.

Permissions:

| Permission | Reason |
| --- | --- |
| storage | Save room and local preferences |
| tabs | List video tabs, show their titles, focus the room, open an explicitly clicked shared title |
| activeTab | Allow on-demand player injection after you click the toolbar icon |
| scripting | Inject the first-party player content script into the selected tab |
| Content script matches | Detect/control players on YouTube, Netflix, Hotstar and JioHotstar |

There is no arbitrary remote fetch proxy, cookie permission, screen capture,
downloads permission, browsing-history permission, or background microphone.
Leave the room or close its owning video tab to release media devices. Collapsing the sidebar deliberately keeps capture and the connection active. An enabled microphone
while waiting for a friend can capture locally and will transmit once that
authenticated friend connects; turn it off if you do not want that behavior.

Version 0.4 adds host permissions for YouTube, Netflix, Hotstar and JioHotstar so
the dock/player scripts can be injected after navigation. Only room.html is
web-accessible on those domains; the remote page cannot read the extension-origin
iframe or its private room state. Camera/microphone/autoplay/PiP permissions are
delegated explicitly to the iframe and remain subject to browser approval. The
local library is serviced by the extension worker because Brave can block frame
IndexedDB. A single-tab session record supports automatic handoff and reconnect.

## Six-digit invitations (0.5)

A short number locates an empty WebRTC waiting room. It is guessable and is not a
private-room credential. The host must compare the displayed certificate-derived
check value with the invited friend over a separate trusted call, then explicitly
approve. Names are unverified labels. Before approval the requester may learn the
host’s display name and connection/network metadata (including IP addresses on a
direct path); they receive no private invitation key, film URL, chat, mic or camera.

Approval sends the existing high-entropy private invitation over the encrypted
waiting-room channel, and a separate authenticated private room connection starts.
The short-code waiting room is then locked and remains reserved while connected.
Approved devices store the private invitation locally for reconnection. Revoke
those capabilities by creating a new private room; merely reopening a new short
number does not revoke them. There is no account identity or global ban system.
Rate limits, expiry and one pending request reduce abuse but cannot eliminate
public-number enumeration, network metadata exposure or denial-of-service.
