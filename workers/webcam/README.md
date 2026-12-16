# Home camera

The Worker serves the viewer and phone pairing page directly. GitHub Pages is not the relay. No camera key or capture belongs in this repository.

The signed-in Windows helper uses Node 26 and FFmpeg (DirectShow). Its per-user installation in %LOCALAPPDATA%\HomeCamera contains host.mjs, ffmpeg.exe, device.txt (the exact Kiyo Pro video device path), keys.cjs, qrcode.js (qrcode-generator 1.5.2) and key.dat (Windows PowerShell ConvertFrom-SecureString, current-user DPAPI). Launch host.mjs with Node at user sign-in. Close the helper to disconnect it. Run keys.cjs with Node under the same Windows user to see the key and pairing QR.

The viewer key is 18 random bytes encoded as unpadded base64url. The iPhone pairing credential is the first 32 hex characters of SHA-256 of iphone: followed by the viewer key. It grants publishing access to that camera only. Pairing uses the URL fragment and clears it immediately. Keep both credentials private.

Deploy with the three Worker bindings supplied on every deploy. HOST_HASH and VIEW_HASH are lowercase hex SHA-256 of the lowercase hex SHA-256 of host: or view: followed by the viewer key, respectively. PHONE_HASH uses host: followed by the phone credential. Never pass original keys to Wrangler. To revoke access rotate the local key, update all three hashes, close existing sessions, restart the PC helper and re-pair the phone.

Each camera has its own Durable Object with in-memory WebSocket routing only. The helper requires proof of key possession before transmitting. Frames use AES-GCM with a fresh 96-bit nonce per frame. The serving origin and code delivered by it must be trusted. No audio, disk recording or camera port forwarding. The PC helper requires a signed-in user session. Safari requires the camera permission, an active foreground tab and an awake phone.
