# Home camera

The Worker serves the viewer and phone pairing page directly. GitHub Pages is not the relay. No camera key or capture belongs in this repository.

The signed-in Windows helper uses Node 26 and FFmpeg (DirectShow). Its per-user installation in %LOCALAPPDATA%\HomeCamera contains host.mjs, ffmpeg.exe, device.txt (the exact Kiyo Pro video device path), keys.cjs, qrcode.js (qrcode-generator 1.5.2), key.dat (Windows PowerShell ConvertFrom-SecureString, current-user DPAPI), camzoom.exe and zoom.txt. Launch host.mjs with Node at user sign-in. Close the helper to disconnect it. Run keys.cjs with Node under the same Windows user to see the key and pairing QR.

camzoom.exe sets the camera's digital zoom (camzoom 100 to 400, where 100 is the full wide view). It prints the value it applied and exits 0. It uses Windows MediaCapture because the Kiyo Pro's DirectShow filter does not expose zoom, and it works while FFmpeg streams. Build it from camzoom.cs with the .NET Framework compiler, then copy it to %LOCALAPPDATA%\HomeCamera. Do not commit the exe.

```powershell
$fw="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"; $wm="$env:WINDIR\System32\WinMetadata"
& "$fw\csc.exe" /nologo /platform:x64 /out:camzoom.exe "/r:$fw\System.Runtime.dll" "/r:$wm\Windows.Foundation.winmd" "/r:$wm\Windows.Devices.winmd" "/r:$wm\Windows.Media.winmd" camzoom.cs
```

zoom.txt holds the last zoom (default 100). The helper applies it at startup and whenever the camera starts. A signed-in viewer's zoom slider sends zoom:NNN. The helper accepts it only while a viewer's proof is current, clamps it to 100 to 400, applies the requests one at a time (keeping only the latest), saves the value and reports zoom:NNN back to viewers.

The viewer key is 18 random bytes encoded as unpadded base64url. The iPhone pairing credential is the first 32 hex characters of SHA-256 of iphone: followed by the viewer key. It grants publishing access to that camera only. Pairing uses the URL fragment and clears it immediately. Keep both credentials private.

Deploy with the three Worker bindings supplied on every deploy. HOST_HASH and VIEW_HASH are lowercase hex SHA-256 of the lowercase hex SHA-256 of host: or view: followed by the viewer key, respectively. PHONE_HASH uses host: followed by the phone credential. Never pass original keys to Wrangler. To revoke access rotate the local key, update all three hashes, close existing sessions, restart the PC helper and re-pair the phone.

Extra cameras (old phones, laptops, anything with a browser and a camera) are added from the signed-in viewer with "add camera". The viewer picks a random 10-character id, derives that device's publishing credential as the first 32 hex characters of HMAC-SHA-256 (key: SHA-256 of devices: followed by the viewer key) of device: followed by the id, and registers the id, a name and the lowercase hex SHA-256 of the lowercase hex SHA-256 of host: followed by that credential. The Registry Durable Object stores only that hash. Registration, listing and removal at /webcam/cameras need a valid viewing ticket (X-View-Ticket). The pairing link is /webcam/pair#<id>.<credential>; the device publishes to /webcam/cam/<id> and remembers its pairing in local storage. Removing a camera deletes its hash and disconnects it. At most 32 extra cameras. A remembered viewer browser stores the HMAC key as a non-extractable CryptoKey, so it can pair new cameras without the viewer key.

Battery: devices whose browser has the Battery API (Android, laptops) send battery:<level>:<0|1> over their camera connection every few minutes. Safari has no Battery API, so an iPhone uses a Shortcuts automation that POSTs JSON {camera, token, level, charging} to /webcam/battery, where camera is iphone or the camera id and token is that camera's publishing token (lowercase hex SHA-256 of host: followed by its credential, the same token it uses to connect). The pair page shows the camera and token with the setup steps when the browser has no Battery API. Each camera's Room keeps the last report in Durable Object storage and sends it to viewers, who show the level, charging state and age.

Phones and laptops keep the camera off until a viewer's proof verifies, and release it about 8 seconds after the last viewer leaves. On iPhone set Settings, Apps, Safari, Camera to Allow so the camera can restart without a tap.

Each camera has its own Durable Object with in-memory WebSocket routing only. The helper requires proof of key possession before transmitting. Frames use AES-GCM with a fresh 96-bit nonce per frame. The serving origin and code delivered by it must be trusted. No audio, disk recording or camera port forwarding. The PC helper requires a signed-in user session. Safari requires the camera permission, an active foreground tab and an awake phone.
