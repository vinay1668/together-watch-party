# Together 0.5 — six-digit invitations

Use desktop Brave on both devices.

1. Leave your room and close the old Together popup/tab before updating.
2. Replace the extracted extension files with the new ZIP's Together folder.
   At `brave://extensions`, enable Developer mode and use Load unpacked, or
   reload the existing extension if you replaced files at the same path.
3. Refresh any already-open streaming tabs so the new sidebar script loads.
4. Open your video on YouTube, Netflix, Hotstar or JioHotstar and click Together's
   toolbar icon. The room appears on the right of the page, with no new window.
5. Host enters their name, chooses hosting, and opens the room. Wait for the
   reserved six-digit code to appear, then read it to your friend.
6. Guest enters their name, chooses joining, enters those six digits, and joins.
   This requests entry; it does not enter the private room yet.
7. Both sides see a check value such as A18F 39C2. Ask your friend to read theirs
   over your existing call. Approve only if the values match. Names can be copied.
8. Host checks the comparison box and clicks Approve friend. The invitation locks
   and the guest receives the private invitation, opens the video, and joins.
9. Enable mic/camera as wanted. Accept browser device prompts. Streaming-service
   login or autoplay may still require a local click.

Previously approved devices save their private invitation. Leaving the join field
blank, or using the last saved number, reconnects that trusted room without another
approval. A new number requests approval to that new host instead. Changing the
host's join number does not revoke saved invitations; New private room in settings
rotates the private key and revokes all previous invitations.

## Collapse and expand

Click the chevron on the panel's left edge, or the chevron in its header, to hide
it. The edge chevron remains visible so you can bring it back. Clicking the
Together toolbar icon on that tab also toggles the panel. Collapsing keeps the
room document mounted: your call and playback sync continue.

The panel follows supported fullscreen containers when the browser can move the
iframe without reloading it. A native fullscreen `<video>` cannot display a DOM
sidebar over it; use theater mode or leave native video fullscreen to see it.

## Controls

- Mic, camera, deafen and push-to-talk are below the camera area.
- The header has floating-camera and settings buttons.
- Chat, React, Sounds and GIFs share a compact activity area.
- Upload GIF/WebP images or short WAV/MP3/OGG/WebM clips with the add buttons.
  Limits: 240 KB per upload, ten seconds per audio clip, 24 custom library items.
  Shift-click a custom item to delete it locally.
- Settings include device selection, volumes, ducking, sounds, pairing and TURN.
- Now watching → Change video tab manually is available as a fallback.
- Connection help contains retries, logs and the real-browser diagnostic test.

Your existing code, name, role and library remain in the same browser profile if
you keep the extension's installation path. Moving the unpacked installation to
another path may give it a different extension ID. Keep a private copy of your
code when reinstalling. No store publication is needed.

## Manual pairing fallback

If the public rendezvous service cannot be reached, open the same video on both
devices **before pairing**. Switch Pairing to Manual invitation/reply in settings
and save, then open/join the room. Host creates an invitation, guest imports it
and copies the generated reply, and host imports the reply. Wait until the reply
is ready before copying. First copy the host’s private invitation key in the Manual invitation section, save it on the guest in that section, and keep it private. Six-digit codes are not used in manual mode.

Manual pairing cannot seamlessly hand a live call to a different page. Open the
same title first and re-pair after full-page navigation. Automatic pairing handles
video-tab handoff/rejoin. Both modes may need your own TURN relay on restrictive
networks; no relay account is supplied.

A full page reload or closing the video tab ends its embedded document. Automatic
mode restores the panel and rejoins after a reload while the browser session is
open. Closing the owning tab ends the room. Collapse the panel to hide it without
ending the call; use Leave room to stop capture and disconnect explicitly.

On unsupported/internal pages, clicking the toolbar opens a regular extension tab
as a setup fallback. It does not open a separate dialog window. When the guest's
supported video opens, the room moves into that page's sidebar.

## Updating from 0.4

Update both devices to 0.5. Your existing private invitation is preserved; the new
six-digit code is an additional approval-only entry path. Anybody who knows an
old private key remains invited until you use New private room to revoke it.
Only read a number after the host starts and it is shown as reserved. An occupied
number is replaced automatically. Reject unexpected requests; never approve a
matching name without comparing the connection check through your other call.
