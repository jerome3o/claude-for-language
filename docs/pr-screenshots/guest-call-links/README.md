# 🔗 Guest links for video calls — screenshots

Phone viewport 412×915 @2× (web: Playwright with Chromium's fake camera — the green test pattern is the "camera";
Lab: Roborazzi). Seeded test data: host "Sam Rivera", guest "Ana".

## Web — the host

![Host invite sheet](01-host-invite-sheet.png)
Video calls → Call with a guest: the call-start screen opens "🔗 Invite a guest" — how many people it lets in (1–4, default 1).

![Link made](02-host-link-made.png)
The link (token in the fragment), when it stops working, Copy / Share (the Web Share API where the browser has it) / Turn off.

![Host admit prompt](06-host-admit-prompt.png)
In the call: "Ana is waiting — Admit / Decline".

![Host guest list](10-host-guest-list.png)
⋯ → 🔗 Invite a guest: the guest list (Remove), the link, Turn off. (This test account can't invite, so "Invite Ana to the app" isn't shown.)

## Web — the guest (`/g#<token>`, no account)

![Guest name entry](03-guest-name.png)
Who invited them, and a name (plain text, ≤ 40 characters).

![Guest camera](04-guest-camera.png)
Camera and microphone, then Join.

![Guest lobby](05-guest-lobby.png)
The lobby: "Waiting for Sam to let you in".

![Guest in the call](09-guest-in-call.png)
In the call: Sam's video, the guest's own camera, mic / camera / board / chat / leave.

![Guest chat](07-guest-in-call-chat.png)
Chat both ways (the host's ● REC: Sam records his own microphone).

![Guest board](08-guest-in-call-board.png)
The board — only the page made in this call (none of the host's earlier pages).

![Link turned off](11-guest-link-turned-off.png)
The host turned the link off: the guest is out at once.

![Expired link](12-guest-expired.png)
An expired link: a clear message, never a crash.

## Lab app — the host

![Lab invite sheet](lab-01-make.png)
Pre-join → 🔗 Invite a guest: how many people.

![Lab link](lab-02-link.png)
The link: Copy / Share… (the Android share sheet) / Turn off.

![Lab waiting banner](lab-03-waiting.png)
"Ana is waiting — Admit / Decline" over the call.

![Lab guest list](lab-04-list.png)
The guests (Remove / Admit / Decline) and "Invite Ana to the app".
