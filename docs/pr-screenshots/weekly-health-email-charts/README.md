# Weekly health & security e-mail: redesign

Rendered from `renderReportHtml` with realistic fake data (example IPs / e-mails), in Chromium at 412 px @2x (phone) and 1280 px.
The HTML is tables + inline styles only (no SVG, no script, no images), the way Gmail web / Android shows it.

![Headline](01-phone-headline.png)
Phone, top: the status line, then only what needs action (one line each + where to look), then a short FYI list.

![Key numbers](02-phone-key-numbers.png)
Phone: key numbers — this week, last week, ▲/▼ in red (worse) / green (better) / grey, and a bar per day (last week grey, this week blue).

![Health and accounts](03-phone-health-accounts.png)
Phone: details, top 5 with counts and small bars; quiet items collapse to one row.

![Probing](04-phone-probing.png)
Phone: probing — top IPs / networks with a NEW badge, "+N more".

![Quiet week](05-phone-quiet-week.png)
Phone: a quiet week — "All quiet", no action list, the key numbers going down in green.

![Dark mode](06-phone-dark.png)
Phone, dark mode (clients that honour `prefers-color-scheme`).

![Desktop](07-desktop.png)
Desktop, 1280 px: one 600 px column.
