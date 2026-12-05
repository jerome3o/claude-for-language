# Coach follow-ups never show raw JSON

A Coach follow-up that came back as a whole check card in raw JSON (the stand-in model's "reply as JSON" case) is now drawn as the card plus its prose. Phone viewport 412×915 @2x.

![Streaming: the card is "Updating the correction…" while its JSON arrives](01-streaming-updating.png)
Web, while the reply streams in: no JSON on screen, an "Updating the correction…" card instead.

![The card, then the prose](02-card-then-prose.png)
Web, the finished reply: the updated check card.

![The prose under the card](03-prose-under-card.png)
Web: the reply's prose below the card.

![After a reload](04-after-reload.png)
Web, after a reload: the stored reply is drawn the same way.

![Lab app, stored reply, dark](05-lab-stored-dark.png)
Lab app (Roborazzi), the stored reply in dark mode: the card, then the prose.

![Lab app, streaming](06-lab-streaming.png)
Lab app, while the card's JSON streams in.
