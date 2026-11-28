# Contributing

Small, focused pull requests are welcome. Describe the user-visible problem, the
change and how you tested it. For larger changes, open a discussion or issue first.

Use Node 22+ and Python 3. Run `npm test`, `npm run check`, and `npm run package`.
Browser tests require Playwright and OpenSSL; see the README. Use disposable
profiles and fake devices. Never commit personal browser data or live credentials.

For playback bugs, include extension/browser versions, the service, the trigger,
expected/actual behavior and whether manual pairing works. Use a non-private
video or fixture when possible. Do not post subscription cookies or account data.

Keep new permissions narrow and explain why they are needed. Changes to admission,
private-key handling or media isolation need meaningful regression tests. Describe
remaining limitations honestly; do not imply a service is verified without testing.

Production scripts must be bundled locally. Use plain DOM text for untrusted data,
validate messages, preserve keyboard access and respect reduced-motion settings.
Original assets and code are MIT-licensed; contribute material you may distribute.
