# Chat: long URLs in Chinese messages

Made-up names, ids and links. Phone shots at 412×915 @2x (touch emulation), desktop at 1366 wide.

![Before, phone, top](01-before-phone-top.png)
Before (phone): my messages with a long YouTube URL spill off the column's LEFT edge, the start of every line clipped; the URL is plain text.

![Before, phone, bottom](02-before-phone-bottom.png)
Before (phone): a reply quoting the long message is clipped too (its one-line quote set the bubble's minimum width).

![After, phone, top](03-after-phone-top.png)
After (phone): the bubbles stay in the column at its right edge, the URL is one underlined link that wraps anywhere, and the Chinese words are still chips.

![After, phone, bottom](04-after-phone-bottom.png)
After (phone): a URL-only message as a link with its preview card (a mocked YouTube card in this shot), the reply with a one-line quote, and their message with a blue link.

![Before, desktop](05-before-desktop-1366.png)
Before (1366): my bubbles stop well short of the right edge (the message row wasn't a flex column) and links aren't links.

![After, desktop](06-after-desktop-1366.png)
After (1366): my bubbles sit at the right edge, links are links, and the URL-only message has its card.

![Lab app](07-lab-links.png)
Lab app: it didn't overflow, but each URL is now ONE tappable, underlined link instead of segmenter pieces.

![Lab app, dark](08-lab-links-dark.png)
Lab app, dark theme.
