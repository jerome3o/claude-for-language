# Weekly health & security e-mail: known traffic, no false alarms

Rendered from `renderReportHtml` with realistic fake data (documentation IPs and example e-mails; Google's and Microsoft's
published ranges for the known traffic), in Chromium at 412 px @2x (phone). The sample week is the first one after the
security log was added: Play's pre-launch robot typed a made-up address into e-mail-code sign-in and CI runners hit
production with placeholder ids.

![FYI with the Known traffic line](01-phone-fyi-known-traffic.png)
Phone, top: "All quiet" — the robot and the CI runners are one FYI line, "Known traffic, left out of the numbers", with a count per source.

![Key numbers with no data last week](02-phone-key-numbers-no-data-last-week.png)
Phone: key numbers read from the new security log say "no data last week" (last week "–"), never "▲ new"; numbers from older tables compare as before.

![Probing with the Known traffic row](03-phone-probing-known-traffic.png)
Phone: probing without the known traffic, which gets its own row (IPs, network, what it did).

![Likely bots](04-phone-likely-bots.png)
Phone: the address only the robot typed is counted with the likely bots; only the real request is listed and flagged.
