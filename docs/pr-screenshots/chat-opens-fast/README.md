# A chat opens from the device, then catches up

The change is that the messages are there at once (docs/CHAT.md "Opening a chat fast"). Only two things look
different, both while older messages are on their way. Older requests were held to take these.

## Web (412 × 915)

![Older messages](01-web-older-messages.png)
Scrolling up: a small "Older messages" pill over the list. The list keeps its place when they arrive.

![Search](02-web-search-whole-history.png)
Search looks through the whole history: "Searching…" until the rest of it is here.

## Lab

![Older messages](03-lab-older-messages.png)
The same pill in the Lab app.

![Search, dark](04-lab-search-dark.png)
"1 of 3…": three matches so far, older messages still coming.
