# A chat opens from the device, then catches up

The change is that the messages are there at once (docs/CHAT.md "Opening a chat fast"). What looks different:
two things while older messages are on their way (requests were held to take these), and a word when messages
may be missing.

## Web (412 × 915)

![Older messages](01-web-older-messages.png)
Scrolling up: a small "Older messages" pill over the list. The list keeps its place when they arrive.

![Search](02-web-search-whole-history.png)
Search looks through the whole history: "Searching…" until the rest of it is here.

![Not up to date yet](05-web-not-up-to-date.png)
Opened from this device while the server fails: messages may be missing, so it says so. Gone once caught up; a quick
open never shows it.

## Lab

![Older messages](03-lab-older-messages.png)
The same pill in the Lab app.

![Search, dark](04-lab-search-dark.png)
"1 of 3…": three matches so far, older messages still coming.

![Not up to date yet](06-lab-not-up-to-date.png)
The same word in the Lab app.
