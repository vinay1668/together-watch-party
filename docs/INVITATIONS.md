# Six digits locate the doorbell; a private key opens the room

The private-room protocol keeps its random 128-bit key, signed SDP envelopes and
certificate-bound mutual HMAC challenge/response. A six-digit number never replaces
that key or becomes the private room's address.

`QuickInvite` creates a second `RoomTransport` with `lobby: true`, using a
domain-separated deterministic derivation of the short number. This lobby key is
publicly guessable by design. It only locates/verifies the doorbell transport;
it is not treated as evidence of identity or authority.

The host reserves the derived lobby ID on the existing public PeerServer. The
server rejects simultaneous ownership (ID-TAKEN). A collision causes a new random
number and another bounded reservation attempt. Only an OPEN reservation is shown
as ready. Failed signaling clears readiness; a locked invitation stays reserved
while its signaling connection is alive. Availability depends on that service.

The guest's lobby connection is data-only: no audio/video transceivers or local
tracks are attached. No app/player/media controller uses that transport. It has no
private room key, movie URL or chat history to share before approval. Names and
network metadata are available during connection setup, as with other direct
WebRTC calls.

Both peers derive an eight-hex-digit check from their actual DTLS certificate
fingerprints. Names and hello nonces do not determine that check. The host compares
it with the invited person over an independent trusted call. The UI requires an
explicit comparison checkbox before approval, and resets that checkbox on every
new request. This human step is essential: a short number or matching display
name is not authentication. This is not a claim to implement ZRTP or a formal PAKE.

Approval is bound to the current request/session ID and current live channel.
Only then is the private invitation key sent over that encrypted channel. The
lobby locks immediately; the guest closes its lobby and starts the separate
private-room transport. Old/stale approvals and failed sends do not grant entry.
Other requesters get a signed closed response; no additional peer can replace the
private call. Declines carry no key, terminate the request, and return the UI to
setup. Pending approval expires at 60 seconds; a guest's overall wait is bounded
at 90 seconds; hosts allow at most five completed approval requests per minute.

The approved device saves the private capability for reconnect and page handoff.
Someone with a previously shared private key is already authorized and does not
need another short-code approval. Revoke everyone by creating a new private room.
Changing the public number alone does not revoke capabilities. There are no user
accounts, recovery, permanent public-number ownership, or hardcoded personal room
keys. Source publication on GitHub therefore publishes code, not a user's room.

Risks and limits: public-number guessing, IP/connection metadata exposure before
approval, service outages and denial-of-service cannot be eliminated with short
public numbers and no dedicated backend. Do not approve based on names alone.
The independent comparison and private invitation storage are part of the trust
model; this feature has functional tests, not an independent security audit.

Reference: [WebRTC security architecture](https://www.rfc-editor.org/rfc/rfc8827.html)
discusses binding identity to fingerprints and independent verification. The
Together doorbell is an application admission layer over WebRTC, not an IdP.
