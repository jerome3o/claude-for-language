# Where every row and setting went

Checked against the old `MorePage.tsx`, `SettingsPage.tsx`, `MoreScreen.kt`, `SettingsScreen.kt` and `MoreExtraRows.kt`. "Both" = web and Lab. Every address is unchanged; `/settings` is now the list of categories.

## More

| Before (More →) | Apps | Now |
|---|---|---|
| Your card → Profile | both | The card at the top of More |
| Use the app as | both | "Learner ⇄" on that card → Settings → App |
| My students (a learner with students) | both | Its own row on More |
| Decks → Decks, Up next, Suspended & snoozed cards | both | Decks & words |
| Practice → Ask Claude / Coach, Sentence Breakdown, Claude conversations | both | Claude & tools |
| Practice → Conversation helper | both | Claude & tools → Experiments |
| Practice → Readers, Mini Lessons, Video calls | both | Lessons & homework |
| Practice → China map, Tone ear, Dates by ear, Write characters, Mahjong, Games in person, Picture hunt, Phone practice, Map quiz | both | Games & practice |
| Practice → Quests | both | Games & practice → Experiments |
| Practice → VR, VR worlds | web | Games & practice → Experiments |
| Practice → Podcasts | Lab | Watch & listen |
| Practice → Watch, My audio, Audio lessons | both | Watch & listen |
| Practice → Clips, Meme review | both | Watch & listen → Experiments |
| Practice → Idioms | both | Decks & words → Experiments |
| From your tutor → Homework, Tutor notes, Lesson Notes, Tutors & connections | both | Lessons & homework |
| Teaching → Students | both | Teaching, and a fixed shortcut |
| Teaching → Lesson Library, Readers, Video calls (tutor account) | both | Fixed shortcuts; Teaching / Lessons & homework |
| Teaching → Exercise catalogue | both | Teaching |
| Teaching → Group class | web | Teaching → Experiments |
| Tools (tutor account): Ask Claude, Sentence Breakdown, Phone practice, Games in person, Mahjong, Dates, Watch, My audio, Idioms, Meme review | both | The same groups as a learner |
| Account → Profile | both | The card at the top (was in both places) |
| Account → Settings | both | Settings |
| Account → Send feedback | both | The bottom of More |
| Account → Sign out | both | Settings → Account & backup |
| Advanced → Duplicate Finder | both | Decks & words |
| Advanced → Sentence Coverage | both | Settings → Advanced |
| Advanced → Full Sync, Debug Console, Copy Debug Dump | web | Settings → Advanced |
| Advanced → Update App | web | Settings → App |
| Advanced → Admin (web), Admin (Lab) | both | The bottom of More, with its badge |
| Lab app → Sounds, Haptics, Offline audio, Open the main app, home-screen widget | Lab | Settings → App |
| Lab app → Full resync + last sync timings, Send debug report | Lab | Settings → Advanced |
| Lab app → Due-card notifications | Lab | Settings → Notifications |

New in the menus: Find a card (Decks & words). Tutor accounts in the Lab app now also see Podcasts, Games in person and Mahjong (the last two were already there on the web). The tabs (Study, Chats, Add, Progress) turn up in the search.

## Settings

| Before (Settings →) | Apps | Now (Settings →) |
|---|---|---|
| Profile | both | The card at the top of More |
| Use the app as, Start on | both | App |
| Audio for your words (offline audio) | both | App |
| Offline mode, Sounds, Haptics | Lab | App |
| Backup | both | Account & backup |
| New cards a day, with Pause new cards on heavy days | both | Study |
| Order new cards by | both | Study |
| New day starts at | both | Study |
| Mini goal | both | Study |
| Don't show a word's other card types on the same day | both | Study |
| Suspended & snoozed cards (link with a count) | both | More → Decks & words; the count is on its page |
| Hard mode, Sentences by ear, Skip the review (spoken answers), Tone check, Example sentence style, Word tags, Show pictures, Shimmer new characters | both | Cards & answers |
| Haptics and sounds on right answers | web | Cards & answers |
| Check new words for mistakes | both | Cards & answers |
| Hard mode in homework, Revision a day, Revisions in the homework stack, Skip handwriting exercises | both | Lessons & homework |
| Listening speed, Real voices | both | Listening & voices |
| Conversation voices | both | Listening & voices |
| Podcast feed | both | Listening & voices (`/settings#podcast-feed` still lands on it) |
| Ask Claude answers in, Listen first | both | Claude & chat |
| Listening mode in new chats, Check my Chinese automatically, Your tutor can see your chats with Claude | both | Claude & chat |
| Notifications, chat e-mails, homework e-mails, video call alerts | both | Notifications |
| Feedback → Send feedback | both | The bottom of More |
| Feedback → Shake to send feedback | both | App |
| About · Licences | web | App |
| Sign out, Sign out of all devices | both | Account & backup |
| Advanced → Usage data, Audio quality, Example sentences / Sentence coverage, Full Sync, debug report | both | Advanced |
| Advanced → Native playback, Playback quality, Debug console, Debug dump | web | Advanced |
| Advanced → Feature Requests | both | Advanced → Feedback you sent |
| Advanced → VR | web | More → Games & practice → Experiments (was in both places) |
| Advanced → Duplicate Finder | both | More → Decks & words (was in both places) |
| Advanced → Update App | both | App |

New: Dark mode in the Lab's App page. It has no switch of its own; the row says it follows the phone and opens the phone's display settings.
