<div align="center">

<a href="public/Re-View.png"><img src="public/Re-View.png" width="128" height="128" alt="Re-View logo, an amber R with a play cutout and a mint leg"></a>

# Re-View

**Your year in movies and TV.**<br>
One personal recap across Plex and Silo.

<details>
<summary><picture><img src="docs/screenshots/trailer.jpg" width="768" alt="Just one more. Watch the 52-second Re-View trailer"></picture></summary>

<img src="docs/screenshots/trailer.webp" width="768" alt="Re-View trailer showing the quiz, combined Plex and Silo history, illustrated chapters, year comparisons, share cards and the poster finale">

</details>

**Download the trailer** · [Widescreen](https://raw.githubusercontent.com/Sietsevdm/Re-View/main/public/trailers/re-view.mp4) · [Portrait](https://raw.githubusercontent.com/Sietsevdm/Re-View/main/public/trailers/re-view-mobile.mp4) · 1080p MP4

[Screenshots](#screenshots) · [Interactive preview](#try-the-design) · [Portainer](#-deploy-with-portainer) · [Docker Compose](#or-with-plain-docker-compose)

</div>

Sign in with Plex or [Silo](#silo-sign-in) to watch your year in chapters, compare favourites on the leaderboard and save a card to share. If you use both, [link your accounts](#link-your-accounts) to combine your viewing history. Re-View uses [Tautulli](https://tautulli.com/) for Plex history and runs in one Docker container with no database or npm dependencies.

You can [enable TMDB for everyone](#artwork-for-everyone) with one server credential. Plex supplies missing posters and backdrops and works on its own if you leave TMDB disabled. [Connect Watchpath](#connect-watchpath) to pick up an unfinished franchise or discover a new one.

## Screenshots

These screenshots use fictional history from the [two-server demo](#try-the-design) and [Plex preview](dev/cinema/README.md). Select any image to open it at full size.

The homepage alternates between your top movie and series. Each backdrop sets the accent colour and fades out below your yearly totals and linked profiles, just above the chapter highlights.

[![Dune Part Two in the amber homepage spotlight with the full recap, 60s cut and four chapter highlights](docs/screenshots/review-intro.jpg)](docs/screenshots/review-intro.jpg)

[![Severance in the TV spotlight with mint accents picked from the backdrop](docs/screenshots/tv-spotlight.jpg)](docs/screenshots/tv-spotlight.jpg)

<details>
<summary>Explore the chapter highlights</summary>

[![Four highlights on the second page, with arrows, a collapse control and access to all chapters](docs/screenshots/chapter-highlights.jpg)](docs/screenshots/chapter-highlights.jpg)

</details>

| Your breakdown | Your top 5 |
|:---:|:---:|
| [![Viewing days, episode counts and movies over a Severance backdrop](docs/screenshots/breakdown.jpg)](docs/screenshots/breakdown.jpg) | [![Five movie posters with aligned progress bars and play counts beneath single-line and wrapped titles](docs/screenshots/top-five.jpg)](docs/screenshots/top-five.jpg) |
| **The Director’s Chair** | **Around the World** |
| [![Denis Villeneuve leads the directors with 122 hours across Dune Part Two and Arrival](docs/screenshots/directors-chair.jpg)](docs/screenshots/directors-chair.jpg) | [![Map of eight countries of origin with the United States selected and its titles listed](docs/screenshots/around-the-world.jpg)](docs/screenshots/around-the-world.jpg) |
| **The Midnight Marathon** | **Your viewing personality** |
| [![A six-hour, 36-minute session spanning midnight with The Matrix, Parasite and Interstellar](docs/screenshots/midnight-marathon.jpg)](docs/screenshots/midnight-marathon.jpg) | [![The Binge Machine earned by spending 81% of watch time on days with at least three hours of viewing](docs/screenshots/viewing-personality.jpg)](docs/screenshots/viewing-personality.jpg) |
| **The Director’s Cut** | **On this day** |
| [![The 60-second cut showing the top movie with 48 seconds remaining](docs/screenshots/directors-cut.jpg)](docs/screenshots/directors-cut.jpg) | [![The top five shows and three films watched on 18 December in previous years](docs/screenshots/on-this-day.jpg)](docs/screenshots/on-this-day.jpg) |

### From the opening montage to the closing credits

| Opening montage | The pilot graveyard |
|:---:|:---:|
| [![Dune Part Two in the opening montage](docs/screenshots/opening-montage.jpg)](docs/screenshots/opening-montage.jpg) | [![An abandoned TV showroom beside shows watched only once](docs/screenshots/pilot-graveyard.jpg)](docs/screenshots/pilot-graveyard.jpg) |
| **The obsession** | **The plot twist** |
| [![Severance accounts for 83% of viewing over 18 days](docs/screenshots/obsession.jpg)](docs/screenshots/obsession.jpg) | [![A jump from crime stories to Paddington 2](docs/screenshots/plot-twist.jpg)](docs/screenshots/plot-twist.jpg) |
| **The franchise collector** | **The other side** |
| [![Three completed franchises on the Watchpath trophy shelf](docs/screenshots/franchise-collector.jpg)](docs/screenshots/franchise-collector.jpg) | [![Personal favourites compared with the rest of the server](docs/screenshots/other-side.jpg)](docs/screenshots/other-side.jpg) |
| **Explore posters** | **The poster finale** |
| [![A searchable poster wall with larger tiles for the most watched titles](docs/screenshots/poster-wall.jpg)](docs/screenshots/poster-wall.jpg) | [![Hundreds of movie and series posters form the amber and mint Re-View R before the credits](docs/screenshots/poster-finale.jpg)](docs/screenshots/poster-finale.jpg) |

### First viewing and returning to a recap

| Spoiler-free mode | Resume your recap |
|:---:|:---:|
| [![The protected homepage hides stats and lets you start a full recap, quiz or short cut](docs/screenshots/spoiler-free.jpg)](docs/screenshots/spoiler-free.jpg) | [![Resume the full recap at The comeback tour or start over](docs/screenshots/resume.jpg)](docs/screenshots/resume.jpg) |

### Personal chapters and quiz

| The unexpected double feature | The comeback tour |
|:---:|:---:|
| [![Comedy to horror with Paddington 2 and Jaws, 14 minutes apart](docs/screenshots/double-feature.jpg)](docs/screenshots/double-feature.jpg) | [![Returning to Severance after 193 days](docs/screenshots/comeback-tour.jpg)](docs/screenshots/comeback-tour.jpg) |
| **The hidden gem** | **The box office** |
| [![One of 24 movie viewers finished Spirited Away](docs/screenshots/hidden-gem.jpg)](docs/screenshots/hidden-gem.jpg) | [![Cinema receipt with popcorn added to 262 movie tickets](docs/screenshots/box-office.jpg)](docs/screenshots/box-office.jpg) |

| Your perfect movie night | The rabbit hole |
|:---:|:---:|
| [![A Friday cinema ticket for science fiction at 20:30, with a running time of 2 hours and 4 minutes](docs/screenshots/movie-night.jpg)](docs/screenshots/movie-night.jpg) | [![Inception, Interstellar and Oppenheimer on a two-week timeline of films directed by Christopher Nolan](docs/screenshots/rabbit-hole.jpg)](docs/screenshots/rabbit-hole.jpg) |
| **The late bloomer** | **The long goodbye** |
| [![Jaws first played 51 years after its release](docs/screenshots/late-bloomer.jpg)](docs/screenshots/late-bloomer.jpg) | [![Breaking Bad took 667 days from the pilot to the last completed episode](docs/screenshots/long-goodbye.jpg)](docs/screenshots/long-goodbye.jpg) |
| **How well do you know yourself?** | **Quiz results** |
| [![Guess the year’s watch time from three choices](docs/screenshots/quiz.jpg)](docs/screenshots/quiz.jpg) | [![The correct month revealed with a score of three out of three](docs/screenshots/quiz-results.jpg)](docs/screenshots/quiz-results.jpg) |
| **Projector warm-up** | **Living backdrops** |
| [![Film projector warming up while Re-View loads the year](docs/screenshots/projector.jpg)](docs/screenshots/projector.jpg) | [![The viewing breakdown over a rainy Severance backdrop with playback controls hidden](docs/screenshots/living-backdrop.jpg)](docs/screenshots/living-backdrop.jpg) |

### Across the years

| Re-View archive | Your viewing history |
|:---:|:---:|
| [![Five illustrated yearly recaps from 2022 to 2026 with their most watched titles](docs/screenshots/archive.jpg)](docs/screenshots/archive.jpg) | [![58 plays of Severance across Plex and Silo, grouped under one title](docs/screenshots/title-history.jpg)](docs/screenshots/title-history.jpg) |
| **Time machine** | **The one that got away** |
| [![The 2020s lead by watch time, with Jaws and Dune Part Two as the oldest and newest films](docs/screenshots/time-machine.jpg)](docs/screenshots/time-machine.jpg) | [![Heat was 87% complete when the viewer stopped watching](docs/screenshots/got-away.jpg)](docs/screenshots/got-away.jpg) |
| **Your biggest discovery** | **Your viewing evolution** |
| [![The viewer finished all 26 episodes of Dark in four days and an hour](docs/screenshots/discovery.jpg)](docs/screenshots/discovery.jpg) | [![Monthly viewing timeline with January’s top genre, movie and show](docs/screenshots/evolution.jpg)](docs/screenshots/evolution.jpg) |
| **Cinema mode** | **After the credits** |
| [![An uninterrupted chapter with playback controls hidden](docs/screenshots/cinema-mode.jpg)](docs/screenshots/cinema-mode.jpg) | [![Rewatch picks and three Watchpath franchise recommendations with reasons](docs/screenshots/after-credits.jpg)](docs/screenshots/after-credits.jpg) |

<details>
<summary><strong>Closing credits, comparisons, Watchpath and account health</strong></summary>

[![The closing credits with posters and viewing hours for the five most watched TV shows](docs/screenshots/closing-credits.jpg)](docs/screenshots/closing-credits.jpg)

| Then vs now | Account settings and connection health |
|:---:|:---:|
| [![Comparing 2024 and 2026 with watch time, monthly viewing and favourite movies and shows](docs/screenshots/then-vs-now.jpg)](docs/screenshots/then-vs-now.jpg) | [![Account settings showing the last successful Plex library check, Silo history and Watchpath catalog status](docs/screenshots/account-settings.jpg)](docs/screenshots/account-settings.jpg) |
| **Your viewing fingerprint** | **Achievements and unlocked secrets** |
| [![Radar chart for bingeing, late nights, rewatches, variety and completion](docs/screenshots/viewing-fingerprint.jpg)](docs/screenshots/viewing-fingerprint.jpg) | [![A golden movie camera for two regular achievements and two secret badges](docs/screenshots/achievements.jpg)](docs/screenshots/achievements.jpg) |
| **Your year in posters** | **Genres in the closing credits** |
| [![The most watched title for each active month](docs/screenshots/year-in-posters.jpg)](docs/screenshots/year-in-posters.jpg) | [![Genre credits ranked by watch time across the viewer’s top titles](docs/screenshots/credits-genres.jpg)](docs/screenshots/credits-genres.jpg) |

| Explore with Watchpath | The platform switch |
|:---:|:---:|
| [![Watchpath guides with unconfirmed progress expanded and suggestions for what to watch next](docs/screenshots/watchpath.jpg)](docs/screenshots/watchpath.jpg) | [![Monthly watch time split between 168 hours on Plex and 92 hours on Silo](docs/screenshots/platform-switch.jpg)](docs/screenshots/platform-switch.jpg) |

</details>

<details>
<summary><strong>More chapters and share cards</strong></summary>

| The Night Owl | Back from the Grave |
|:---:|:---:|
| [![An owl with popcorn celebrates 41 hours watched after midnight](docs/screenshots/night-owl.jpg)](docs/screenshots/night-owl.jpg) | [![A golden filmstrip phoenix rises beside Dune Part Two and Inception, both finished after an early stop](docs/screenshots/back-from-grave.jpg)](docs/screenshots/back-from-grave.jpg) |
| **Your comfort show** | **The Rewatch King** |
| [![A ginger cat curls up with the remote beside seven repeat viewings of Shogun](docs/screenshots/comfort-show.jpg)](docs/screenshots/comfort-show.jpg) | [![A crowned lion watches over two movies and an episode of Severance ranked by complete plays](docs/screenshots/rewatch-king.jpg)](docs/screenshots/rewatch-king.jpg) |
| **Cinema ticket** | **Film poster** |
| [![A ticket for the Back from the Grave chapter with names hidden](docs/screenshots/chapter-ticket.jpg)](docs/screenshots/chapter-ticket.jpg) | [![A full recap in the style of a film poster](docs/screenshots/film-poster.jpg)](docs/screenshots/film-poster.jpg) |

</details>

| Sign in with Plex or Silo | Choose a Silo profile |
|:---:|:---:|
| [![Plex and Silo sign-in with spoiler-free mode enabled beneath both buttons](docs/screenshots/sign-in.jpg)](docs/screenshots/sign-in.jpg) | [![Silo household with Alex and Sam’s PIN-protected profile](docs/screenshots/silo-profiles.jpg)](docs/screenshots/silo-profiles.jpg) |

Choose **Watch trailer** before signing in to see a 52-second preview with sample profiles. Re-View streams the English, silent trailer from your own server only when you open it. Hold your phone upright for the portrait cut or turn it sideways before opening for widescreen. Rotating during playback keeps your place.

The [Year in Film](dev/cinema/README.md#the-year-in-film) reel loads locally before you sign in. Use the round button beside **Watch trailer** to pause its light and dust effects. They start paused if your device requests reduced motion. [On mobile](docs/screenshots/mobile-sign-in.jpg), the spoiler switch sits just below both sign-in buttons. Your most watched movie and TV show appear when the recap is revealed.

| After Plex sign-in | Add Silo later from My Re-View |
|:---:|:---:|
| [![Choose Sign in with Silo or Continue with Plex before the homepage loads](docs/screenshots/link-prompt.jpg)](docs/screenshots/link-prompt.jpg) | [![Sign in with Silo from a protected Plex homepage](docs/screenshots/home-silo.jpg)](docs/screenshots/home-silo.jpg) |

[On a phone](docs/screenshots/mobile-link-prompt.jpg), the two choices stack so you can tap either one before opening your recap.

| Link from the account menu | Manage your link |
|:---:|:---:|
| [![Alex starts linking a Silo account while signed in with Plex](docs/screenshots/profile-links.jpg)](docs/screenshots/profile-links.jpg) | [![Alex’s linked accounts with options to view the recap or unlink](docs/screenshots/accounts-linked.jpg)](docs/screenshots/accounts-linked.jpg) |

| Both servers on the homepage | Linked profiles expanded |
|:---:|:---:|
| [![The movie backdrop fades below the Plex and Silo watch bar and above the chapter highlights](docs/screenshots/linked-banner.jpg)](docs/screenshots/linked-banner.jpg) | [![Alex’s 149 Plex hours and 97 Silo hours combine into one 246-hour recap](docs/screenshots/linked-history.jpg)](docs/screenshots/linked-history.jpg) |

| Combined activity | Silo data by year |
|:---:|:---:|
| [![Viewing activity across both servers with separate traffic totals](docs/screenshots/servers.jpg)](docs/screenshots/servers.jpg) | [![Silo transfers by month, fun facts and viewing activity](docs/screenshots/silo-data.jpg)](docs/screenshots/silo-data.jpg) |

| Chapter map | Poster quick view |
|:---:|:---:|
| [![The chapter map grouped by theme with a shortcut to the credits](docs/screenshots/chapter-map.jpg)](docs/screenshots/chapter-map.jpg) | [![Shogun viewing hours split between Plex and Silo](docs/screenshots/quick-view.jpg)](docs/screenshots/quick-view.jpg) |

| Biggest binge | Taste twin |
|:---:|:---:|
| [![A 13-hour binge with posters for Interstellar, Oppenheimer and Inception](docs/screenshots/review-biggest-binge.jpg)](docs/screenshots/review-biggest-binge.jpg) | [![A 93% taste match with Mila and three shared favourites](docs/screenshots/review-taste-twin.jpg)](docs/screenshots/review-taste-twin.jpg) |
| **Transcode shame** | **The graveyard** |
| [![A relaxed server with blue fans converts video for 14% of the viewer’s plays](docs/screenshots/review-transcode.jpg)](docs/screenshots/review-transcode.jpg) | [![A moonlit cemetery for seven movie plays stopped before halfway](docs/screenshots/review-graveyard.jpg)](docs/screenshots/review-graveyard.jpg) |

<details>
<summary><strong>All five levels of each animated chapter</strong></summary>

The recap picks a scene from your viewing history. In the [local preview](#try-the-design), you can select any level and use **Motion** to compare it with the still artwork.

| Server at 90% transcoding | Graveyard at 42 abandoned movie plays |
|:---:|:---:|
| [![Steam rises from an overloaded server above the five transcode ranges](docs/screenshots/transcode-levels.jpg)](docs/screenshots/transcode-levels.jpg) | [![A cinema overlooks the cemetery above the five graveyard ranges](docs/screenshots/graveyard-levels.jpg)](docs/screenshots/graveyard-levels.jpg) |

</details>

<details>
<summary><strong>Mobile homepage, chapters and sharing</strong></summary>

| Home | Top show | First and last plays |
|:---:|:---:|:---:|
| [![Mobile homepage with Dune Part Two, yearly totals and chapter highlights](docs/screenshots/mobile-home.jpg)](docs/screenshots/mobile-home.jpg) | [![Severance as the viewer’s most watched show](docs/screenshots/mobile-top-show.jpg)](docs/screenshots/mobile-top-show.jpg) | [![Bookends with episode numbers, dates and series posters](docs/screenshots/mobile-bookends.jpg)](docs/screenshots/mobile-bookends.jpg) |
| **Touch controls** | **The franchise collector** | **The poster finale** |
| [![Tap the right side or swipe right to advance](docs/screenshots/mobile-touch.jpg)](docs/screenshots/mobile-touch.jpg) | [![A row of completed film collections on a phone](docs/screenshots/mobile-collector.jpg)](docs/screenshots/mobile-collector.jpg) | [![The completed Re-View poster mosaic on a phone](docs/screenshots/mobile-finale.jpg)](docs/screenshots/mobile-finale.jpg) |
| **Top actresses** | **Countries of origin** | **Longest session** |
| [![The Director’s Chair with the Actresses tab selected and Zendaya in first place](docs/screenshots/mobile-chair.jpg)](docs/screenshots/mobile-chair.jpg) | [![Mobile world map with a country selector and matching movies and shows](docs/screenshots/mobile-world.jpg)](docs/screenshots/mobile-world.jpg) | [![Three marathon posters with timestamps and the first movie selected](docs/screenshots/mobile-marathon.jpg)](docs/screenshots/mobile-marathon.jpg) |
| **Monthly favourites** | **Title history** | **Watchpath picks** |
| [![The mobile timeline with January selected](docs/screenshots/mobile-evolution.jpg)](docs/screenshots/mobile-evolution.jpg) | [![Plays of Severance on the linked accounts, newest first](docs/screenshots/mobile-title-history.jpg)](docs/screenshots/mobile-title-history.jpg) | [![Mobile recommendations with direct links to Watchpath guides](docs/screenshots/mobile-after-credits.jpg)](docs/screenshots/mobile-after-credits.jpg) |
| **Spoiler-free mode** | **Double feature** | **The box office** |
| [![Protected mobile homepage](docs/screenshots/mobile-spoiler-free.jpg)](docs/screenshots/mobile-spoiler-free.jpg) | [![Two contrasting films watched back to back](docs/screenshots/mobile-double-feature.jpg)](docs/screenshots/mobile-double-feature.jpg) | [![Mobile cinema ticket estimate with optional snacks](docs/screenshots/mobile-box-office.jpg)](docs/screenshots/mobile-box-office.jpg) |
| **Movie night** | **The rabbit hole** | **Quiz** |
| [![Cinema ticket for a Friday night](docs/screenshots/mobile-movie-night.jpg)](docs/screenshots/mobile-movie-night.jpg) | [![Three Christopher Nolan movies in viewing order](docs/screenshots/mobile-rabbit-hole.jpg)](docs/screenshots/mobile-rabbit-hole.jpg) | [![The first quiz question with three watch time options](docs/screenshots/mobile-quiz.jpg)](docs/screenshots/mobile-quiz.jpg) |
| **The late bloomer** | **The long goodbye** | **Viewing personality** |
| [![Jaws release year and first play on a phone](docs/screenshots/mobile-late-bloomer.jpg)](docs/screenshots/mobile-late-bloomer.jpg) | [![Breaking Bad timeline from pilot to completion](docs/screenshots/mobile-long-goodbye.jpg)](docs/screenshots/mobile-long-goodbye.jpg) | [![The Binge Machine portrait on mobile](docs/screenshots/mobile-personality.jpg)](docs/screenshots/mobile-personality.jpg) |
| **Viewing fingerprint** | **Closing credits** | **Share card** |
| [![The mobile viewing fingerprint with all five percentages explained](docs/screenshots/mobile-fingerprint.jpg)](docs/screenshots/mobile-fingerprint.jpg) | [![Mobile credits showing the top five series with playback controls](docs/screenshots/mobile-credits.jpg)](docs/screenshots/mobile-credits.jpg) | [![The portrait recap card with Save image and Share controls](docs/screenshots/mobile-share.jpg)](docs/screenshots/mobile-share.jpg) |

</details>

<details>
<summary><strong>Streaming data for all time and a selected year</strong></summary>

| All time | 2025 |
|:---:|:---:|
| [![55.15 TB streamed remotely across five years, with an explanation of what counts as a remote stream](docs/screenshots/data.jpg)](docs/screenshots/data.jpg) | [![2025 selected with 15.38 TB streamed, a monthly chart, eight fun facts and four server records](docs/screenshots/data-year.jpg)](docs/screenshots/data-year.jpg) |

</details>

<details>
<summary><strong>Leaderboard and admin</strong></summary>

[![Alex appears once on the combined leaderboard after linking Plex and Silo](docs/screenshots/leaderboard.jpg)](docs/screenshots/leaderboard.jpg)

[![Admin overview with server totals, watch time by month and playback devices](docs/screenshots/admin.jpg)](docs/screenshots/admin.jpg)

</details>

## Try the design

Run `npm run demo:dual` from the repository root with Node.js 22 or later. The real app runs against local sample servers on ports 42817 and 42818. Both approval pages use fictional accounts. The demo discards changes on restart.

1. Open [Re-View](http://127.0.0.1:42818/) and choose **Sign in with Plex → Approve**. When asked to add Silo, choose **Sign in with Silo → Open Silo → Approve**. If you chose **Continue with Plex**, open **Link Silo account** from the account menu to continue.
2. Return to Re-View and select **Alex**. The recap now includes 149 hours on Plex and 97 on Silo. Check the combined leaderboard, then choose **Manage link → Unlink accounts** from the account menu and confirm.
3. To try the reverse, sign out and choose **Sign in with Silo**. Approve and choose **Alex**, then use **Link Plex account → Sign in with Plex → Approve**.

To test a PIN-protected profile, open [Silo sign-in](http://127.0.0.1:42818/) in a private window and choose **Sam** with the demo PIN `1234`.

For a complete example, open [Sietse’s linked demo account](http://127.0.0.1:42817/) and select **All servers**. Choose **Turn off spoiler-free mode** to explore the dashboard immediately. Explore the chapters, select a badge, open a sample Watchpath guide or save a chapter as a cinema ticket. Try **Account settings → Appear anonymously** and save. Open [Mila’s viewer account](http://127.0.0.1:42817/?user=2) to see how the leaderboard changes.

The [interactive recap preview](http://127.0.0.1:42818/demo-recap) opens at **Then vs now** and **The closing credits**. Try any two of the five sample years. In **Account settings**, the demo shows a successful Plex library check, Silo history awaiting a fresh sign-in and the local Watchpath catalog. All three use fictional data.

For the standalone Plex design preview, run the following command. Both demos work without credentials.

```bash
node dev/cinema/preview.js
```

Open [the homepage](http://127.0.0.1:41827/) or jump to [Biggest binge, Transcode shame and The graveyard](http://127.0.0.1:41827/#chapter-preview). Switch between the movie and TV backdrops, then scroll down to see the glass navigation darken over the artwork. Change the year or choose another demo viewer to see how the recap changes. The sample history and posters stay outside the Docker image.

[Play the 12-second poster finale](http://127.0.0.1:41827/#finale) or open the [poster wall and chapter tour](http://127.0.0.1:41827/#reel) to search your year, switch to monthly favourites and try the opening montage. Use the preview menu to jump straight to each scene. The sample trophies and update times are fictional.

Open the [cinema preview](http://127.0.0.1:41827/#encore) to try the four new chapters, spoiler-free mode, an unfinished recap, genre lighting and cinema prices. The sample for **The hidden gem** illustrates a larger audience of 24 viewers.

Open the [guided preview](http://127.0.0.1:41827/#premiere) to jump between the new chapters, play three quiz rounds, compare five portraits and five award illustrations, or replay the projector. Under **Living backdrops**, switch between Severance and Dune. The standalone preview uses sample cast, director and country data. The two-server demo skips TMDB lookups.

To try the animations, open the [server](http://127.0.0.1:41827/#transcode-preview) or [graveyard](http://127.0.0.1:41827/#graveyard-preview) preview. Select a thumbnail, then switch between **Server** and **Graveyard** to compare the same level in both chapters.

On [Data](http://127.0.0.1:41827/#data), select [2025](http://127.0.0.1:41827/#data/2025) to see the monthly breakdown and how the fun facts and server records change. Choose **All time** to compare years again.

## ✨ Features

### Your Re-View
The full recap opens with a short montage of your most-watched movies and series, followed by your name and the Re-View logo. You can pause or skip the opening. Resume, the quiz, the 60-second cut and reduced-motion playback go straight to their first chapter.

**Last updated** at the bottom of My Re-View shows the most recent successful history fetch for each selected, connected service and the last Watchpath catalog fetch. Re-View refreshes active current-year history in the background about every ten minutes. The dashboard checks for changes when visible and leaves a running recap or open dialog alone. Idle history jobs stop after 30 minutes. Use **Account settings → Connection health** for your personal library checks.

Choose **Play Re-View** for the full recap or **60s cut** for The Director’s Cut. The short version shares one minute across up to ten highlights, then stops at the summary. Use the arrow keys to change chapters and the space bar to pause. Choose **Chapters → Scroll through** to read at your own pace. The player works on phones and desktops and respects your device’s reduced motion setting.

- **Touch controls** work during playback and the credits. Tap the right side or swipe from left to right to advance. Tap the left side or swipe from right to left to go back. Tap the centre to show the controls. You can still scroll, select a poster, explore a map and answer quiz questions without changing chapters.
- **Chapters** groups the year into sections, from the big picture and viewing habits through discoveries, favourite stories and the closing act. The map and list share the same order and skip empty sections.
- **Spoiler-free mode** starts on for new viewers. You can change it below the sign-in buttons or in **Account settings**. Leave the switch untouched to use your saved choice. The homepage hides the featured title, stats and highlights until you reach the last chapter for that year and server selection. You can also turn it off early.
- **Resume** returns to the last chapter of the full recap, quiz or 60s cut. Progress follows your account across devices, separately for each year and server selection. If your viewing history changes the questions, **Start over** gives you a fresh quiz.
- **How well do you know yourself?** Choose **Play with quiz** beside **Play Re-View** to guess your own viewing statistics. Each question pauses playback before the relevant chapter. Pick an answer or skip, then choose **Continue** to resume. After the last answer you can try again. Regular playback and the 60s cut run uninterrupted.
- **Cinema mode** hides the player controls after three seconds of inactivity during a recap or the closing credits. Move the pointer, tap the centre or use the keyboard to bring them back. Pausing keeps the controls visible.
- **Re-View archive** opens from the account menu or the shortcuts below your top five. Each year with recorded plays gets a cover based on the title you watched longest. Select a cover to open that year and compare it with another.
- **Viewing history** opens from a movie or series poster. If the poster selects a month or a play, use **Viewing history** in the selection details. This list includes all available years across your linked accounts, even when your recap shows a single server. Exact mirrored plays appear once. Select **Show older plays** to continue through the list.
- **After the credits** uses your top movie and show for the selected year to find similar titles on TMDB. Re-View skips titles in your playback history across all years and both linked servers, even with a server filter selected. With Watchpath configured, it also checks your connected Plex and Silo libraries for watched or started titles, including imports without a recorded play. If a library lacks a watched flag and the title has no recorded plays, it may still appear. Rewatches have their own **Worth another watch** label.

- **Homepage spotlight** alternates every eight seconds between your most watched movie and TV show, starting with the one you watched longest. Use the arrows or indicators to pick a title, press play to resume rotation or select the title for details.
- **On this day** shows your longest play on today’s date one, two and three years ago. It follows the server filter and the server’s calendar, independently of the recap year. Dates without a recorded play are skipped.
- **Adaptive artwork** picks accent colours from the backdrop and adjusts the crop to keep the subject clear of the menu. The browser analyses the image locally using face detection where available and image detail elsewhere. Chapter changes add a gentle dissolve, projector flicker and light leak when motion is enabled.
- **Living backdrops** use the colours and brightness of the artwork to suggest rain, drifting dust, snow or soft light. A film projector warms up while your recap loads. It adds no waiting time.
- **Genre lighting** uses the featured title’s known genres. Horror gets a darker frame and a slow flicker, science fiction gets cool light and comedy gets a warmer glow. Reduced motion keeps the lighting still.
- **The unexpected double feature** looks for consecutive films you watched for at least ten minutes each and finished to 90% or more, at most an hour apart. It favours contrasting genres and breaks ties by shortest gap. Gaps are estimates when a stop time is unavailable.
- **The comeback tour** shows the longest break of at least two calendar months before you returned to a series that year.
- **The hidden gem** finds a movie you finished that at most 10% of the year’s movie finishers also completed. It needs at least ten distinct movie finishers and a complete server history. Only aggregate counts appear.
- **The box office** prices one cinema ticket per movie play. Toggle popcorn and a drink to add one of each selected extra per visit.
- **Chapter highlights** shows up to four at a time. Use the arrows to switch pages or select the heading to collapse the section. Re-View remembers that choice. Choose **All chapters** to switch between a connected map and a list. Both track the chapters you visit for each viewer and year until you reload or sign out.
- **Chapter backdrops** alternate between your five most watched movies and five most watched shows. Replaying a chapter, opening it in scroll view or sharing it keeps the same pick. Title-specific chapters and illustrated scenes keep their own artwork.
- **Total watch time** in hours and days, plus a breakdown of episodes, shows and movies
- **Year vs. last year**, comparing the same period while the year is still running
- **Then vs now** compares any two available years for the same viewer and server selection. Swap the years to reverse the comparison. Each year includes all its recorded viewing, with daily averages for comparing a year in progress to a finished year.
- **The closing credits** feature your favourite series, movies, genres and earned badges. Choose **Roll credits** in the chapter picker or final summary. Genre rankings use watch time for up to five top movies and five top shows with genre information from TMDB or Tautulli. Each title contributes its watch time to each of its genres.
- **Top show and top movie** with posters, plus your top 5 of each. The coloured line below each title shows its share of your TV or movie watch time. Select **…** for the exact watch time, percentage and play count.
- **Daily rhythm** covers your peak hour, favourite day and busiest month.
- **Biggest binge day** with up to three posters ranked by watch time. Select a poster to see how long you watched that movie or series on the day.
- **The Midnight Marathon** finds your longest session at any hour, even across midnight. Breaks up to 15 minutes keep a session together. Breaks add no viewing time and overlapping plays count only once. Select a poster on the timeline for play details.
- **The Director’s Chair** ranks directors, actors and actresses by watch time. Select a person to see the titles behind their ranking. TV directing credits use specific episodes. Cast rankings use movie or season credits.
- **Around the World** lets you explore where your favourites came from. Select a country on the map or in the list. A co-production contributes its watch time to each country of origin. Both this chapter and The Director’s Chair use TMDB for up to 20 top titles and up to four seasons per series. Each shows how much information was available.
- **The rabbit hole** connects two or three of your top 20 titles through a franchise, cast member or director. It reuses the TMDB credits above and shows the first play of each title that year, favouring groups watched within 30 days.
- **Longest streak** of consecutive viewing days
- **First and most recent play** of the year with their movie or series posters
- **Trusty sidekick** reveals the device you used most.
- **Transcode shame** shows the percentage of plays that needed video conversion. Fans spin faster as the server goes from relaxed (0–20%) to balanced (21–40%), mildly warm (41–60%), sweating (61–80%) and overloaded (81–100%).
- **The graveyard** counts movie plays that stopped before 50% completion in the selected year. The scene changes from a sunlit clearing (0) to a solitary grave (1–4), a moonlit cemetery (5–14), crowded rows of candles (15–29) and a cinema in a thunderstorm (30+). TV-only recaps skip this chapter.
- **Server leaderboard rank** and your share of everything watched
- **Taste twin** finds the viewer with the most similar taste and shows up to three shared favourites.
- **Your viewing personality** gives you a title like The Night Owl or The Binge Machine and shows the viewing habits that earned it. Each title gets one of five illustrated portraits.

### Looking back
Chapters reflect the year and server you select. Some appear only when your history includes a matching play. For these chapters a finished movie or episode needs at least 90% recorded progress.

- **Time machine** shows the oldest and newest productions with known release years. Your favourite decade is the one you spent the most time watching. Series use their premiere year.
- **The one that got away** picks the film you stopped closest to the finish, from 70% to just under 90%. Any recorded completion in the selected history rules it out, including in another year.
- **Your biggest discovery** measures elapsed time from the first recorded play to finishing every regular episode in the same year. Re-View checks TMDB episode counts for ended or cancelled shows. Ongoing series, earlier watches, specials and incomplete runs don’t qualify.
- **The late bloomer** finds the oldest production you first played that year, based on the history Re-View can verify.
- **The long goodbye** spans the first recorded pilot play to the first time you finished every regular episode of an ended or cancelled series. It can start in an earlier year. The run belongs to the year you completed it.
- **Your perfect movie night** prints a ticket with your most common day and half-hour start window, favourite genre by watch time and median viewing duration. It uses movie plays of at least ten minutes.
- **Your viewing evolution** charts watch time by month. Select a month or use the arrow keys to see the leading genre, movie and series by watch time. A title can contribute to multiple genres.

The extra chapters load in the background. Re-View uses available playback metadata and can check up to 60 titles with TMDB, prioritising possible series completions and your most watched titles. The release-year count and timeline indicate gaps. If playback history is incomplete, Re-View skips the near-finish, first-watch, series completion and movie-night chapters.

- **Your year in posters** is the last chapter of the full recap. Hundreds of poster tiles come together to form the Re-View logo, then the closing credits roll. Pause, replay or select **Explore posters** to browse the year. The animation uses up to 256 distinct images, repeating them to fill the logo. With reduced motion, you can browse the wall and select **View logo** to see the finished mosaic.
- **Explore posters** includes every identifiable movie and series in the selected year and server history. The largest tiles have the most watch time. Search the entire wall, select a poster to open its viewing history, or switch to **Monthly picks** for the most-watched title each month. The wall loads in groups of 60. The monthly reel stays available while all-year history loads.
- **The pilot graveyard** lists series whose only recorded play is a first-season pilot watched to at least 90%. It checks all years of the selected history for a return visit.
- **The obsession** finds a run of 7 to 31 days where one title took at least half your viewing time. It requires three hours across at least three days and favours sustained runs.
- **The plot twist** spots a change from a familiar genre to a rare one. It compares each new title with what came before it that year, counting series once even when you watched a whole season.
- **The franchise collector** displays the franchises you finished during the selected year across linked accounts. Choose a trophy to open its [Watchpath guide](#connect-watchpath).
- **The other side** compares your favourites with server hits you skipped that year. At least five other viewers must have watched something. A server pick needs at least three other viewers. Only totals appear.

Re-View skips the pilot, obsession and genre change chapters when personal history is incomplete. Missing titles can also affect the poster wall. A note appears when only part of the history loaded.

- **The Night Owl** estimates how much viewing fell between midnight and 5 am in the server’s time zone. A play from 11:30 pm to 1 am contributes one hour. Re-View uses the start time and watched duration.
- **Your comfort show** finds the series with the most repeat viewings of episodes you already finished. You can earn it by watching the same episode twice.
- **The Rewatch King** ranks up to three movies or individual episodes by how often you finished them.
- **Back from the Grave** counts distinct movies you stopped before halfway and finished later. It shows up to three posters. Resuming a film and finishing it once counts as one completion.
- **The platform switch** compares Plex and Silo watch time month by month. Link both accounts, watch on each in the same year and select **All servers**.

### Your viewing fingerprint
The five percentages on the radar use movie and episode plays with recorded watch time. A missing measurement appears as a dash.

| Habit | How Re-View measures it |
|---|---|
| Bingeing | Share of watch time on days with at least three hours of viewing, grouped by the day each play started |
| Late nights | Share of watch time between midnight and 5 am in the server’s time zone |
| Rewatches | Share of identifiable movie or episode finishes that repeat a finish from earlier in the year |
| Variety | Distinct movies and series divided by plays with a known title |
| Completion | Share of plays with known progress that reached at least 90% of the runtime |

### Achievements
Select a badge on the homepage or in the recap to see its rarity, requirements and progress for the selected year and server. The chapter artwork changes from a slate (0) to a ticket (1), reel (2–3), camera (4–5) or crown (6+). Secret badges count towards the illustration.

**Hidden achievements** appear only after you earn them. Select one to discover what unlocked it. Earned badges also appear in the closing credits.

| Badge | How to unlock it |
|---|---|
| Marathon Master | Watch 10 hours in one day. |
| Midnight Director | Watch 100 hours between midnight and 5 am. |
| Unstoppable | Watch on 30 consecutive days. |
| Grave Digger | Stop 30 movie plays before halfway. Repeat attempts count. |
| Server’s Best Friend | Use Direct Play for every play. Direct Stream, conversion and unknown playback methods don’t qualify. |
| Double Agent | Link Plex and Silo, watch on both in the same year and select **All servers**. |

### Share a recap or chapter
Choose **Share card** on the homepage or **Share chapter** during playback. Pick what to include and try **Classic**, **Film poster** or **Cinema ticket**. Viewer and server names are hidden by default. Check the preview before sharing because it can still show titles, artwork and viewing totals. **Save image** downloads a 1080 × 1920 PNG. On supported devices, **Share** opens your device’s sharing menu.

### Account settings
Open your profile menu and select **Account settings** to see your sign-in, manage a link and choose what other viewers see. Choose **Save changes** to apply your settings across all years.

**Connection health** shows whether Re-View can read playback history, check watched titles in each connected library and load Watchpath’s public catalog. A linked account can supply history even when it needs a fresh sign-in for watched titles. The last successful library check belongs to this session. Choose **Check again** to refresh the checks without changing your settings.

- **Public display name** replaces your profile name on shared pages and in Taste Twin matches. Leave it blank to use your profile name. Use up to 32 characters without `@`, angle brackets or hidden characters.
- **Appear anonymously** hides your name, picture and personal favourites on shared rankings. Your rank, watch time, play count and transcode figures remain visible. In the longest session record, only the duration remains. Anonymous viewers also sit out Taste Twin matching.
- **Taste Twin** lets you opt out of receiving matches and appearing as someone else’s match. Your preference is remembered while you appear anonymously.

When you link two accounts, Re-View uses the more private choice from either account. Saving while linked applies your choices to both accounts, even if you unlink later.

### Leaderboard
Compare active viewers by hours watched and see the **top 25 shows** and **top 25 movies** by watch time. **Transcode shame** ranks viewers with at least five plays by the percentage that needed transcoding.

### Data
With both servers enabled, **All servers** combines viewing time, plays and active viewers for the selected year. The traffic cards stay separate because they measure different things. Choose **Explore Silo** for monthly transfers and fun facts, or **Explore Plex** for remote streams and server records.

The server is the computer running Plex or Silo. When it sends video over the internet to someone outside its home network, Plex counts a **remote stream**. If a friend hosts Plex, watching on your own Wi-Fi counts too.

In **Plex**, choose **All time** to compare remote streaming across years. Select a year from the menu, chart or list to see that year’s total, monthly breakdown and eight fun facts, including how long the download would take on a 56k modem. Select **All time** to return to the overview.

The same selection filters the server’s longest session, peak simultaneous streams, total plays and library additions. Plex and Tautulli can have different amounts of history, so some years may have only a few records. The Data year is independent of your personal Re-View year.

### Admin
Check total plays, active viewer counts, monthly watch time and playback devices. With Silo connected, choose either server or both. Admins can refresh the data. They cannot open someone else’s recap or manage another viewer’s links.

Under **Cinema prices**, choose a currency and enter local ticket, popcorn and drink prices. **Save prices** applies them to everyone’s estimates. The initial prices are €12, €5 and €3.50 respectively.

## 📋 Requirements

- **Docker** (standalone, not Swarm), optionally with **Portainer** CE 2.x
- **Plex Media Server**
- **Tautulli** connected to that Plex server, with its API enabled
- **Plex Pass** is optional for the recap. Plex bandwidth statistics require it.
- Viewers need a Plex account with server access or, when [Silo sign-in](#silo-sign-in) is enabled, an account on your Silo server.
- Optional [Silo Server](https://github.com/Silo-Server/silo-server) with the v2 admin playback history and Insights endpoints

## 🚀 Deploy with Portainer

1. Collect your settings first. See [Finding your settings](#-finding-your-settings) below.
2. In Portainer, go to **Stacks → Add stack** and give it a name, e.g. `re-view`.
3. Choose **Repository** as the build method and fill in:
   - **Repository URL:** `https://github.com/Sietsevdm/Re-View`
   - **Repository reference:** `refs/heads/main`
   - **Compose path:** `docker-compose.yml`
4. Under **Environment variables**, add your settings one by one, or switch to **Advanced mode** and paste them in `.env` format:
   ```
   TAUTULLI_URL=https://tautulli.example.com
   TAUTULLI_API_KEY=your-tautulli-api-key
   SESSION_SECRET=a-long-random-string
   TZ=Europe/Amsterdam
   PLEX_URL=https://plex.example.com
   PLEX_TOKEN=your-plex-token
   TMDB_READ_TOKEN=
   SILO_URL=
   SILO_API_KEY=
   SILO_LOGIN=false
   SILO_PUBLIC_URL=
   WATCHPATH_URL=
   WATCHPATH_PUBLIC_URL=
   ```
5. Click **Deploy the stack**. Portainer downloads the code and builds the image (the first time takes a minute).
6. Open `http://<your-docker-host>:8080` and sign in with Plex.

If a required setting is missing, the deploy stops with a message like *"required variable TAUTULLI_URL is missing a value"*.

### Updating

**Keeping Plex and Silo connected.** Keep the same `SESSION_SECRET` and the writable `review-data` volume mounted at `/app/data`. Active sign-ins, verified library access and saved Watchpath cards then survive a restart or redeploy in the same browser. Updates do not extend the original expiry times.

**Upgrading from 12-hour Silo sessions.** Existing approvals keep their original expiry. If you signed in with Plex, choose **Manage link → Reconnect Silo** once to keep Silo connected for the rest of that Plex session. If you signed in with Silo, sign in again to start a new 30-day session. Your verified link stays in place.

**First upgrade from memory-only sessions.** Previous versions kept library access in memory, so you may need to reconnect once. If you’re still signed in with Plex, choose **Reconnect Plex** and use **Manage link** to reconnect Silo. If you used Silo to sign in, sign in with Silo again and reconnect Plex under **Manage link**. Your verified account link stays in place. Check both libraries under **Connection health**.

**Upgrading from manual linking?** Re-View ignores the old admin-created links and leaves the original files on disk. Enable [Silo sign-in](#silo-sign-in) and ask viewers to [link their own accounts](#link-your-accounts) once. Until then, each account shows its own history.

If your stack uses the old `Plex_Re-View` repository, point it at `https://github.com/Sietsevdm/Re-View`. Keep the existing stack name and environment variables. The Compose service and container still use `plex-review` so reverse proxies can keep their existing target.

Open the stack in Portainer and click **Pull and redeploy**. The image is rebuilt from the latest code on every deploy. If you'd like updates to happen automatically, turn on **GitOps updates** on the stack.

### Or with plain Docker Compose

```bash
git clone https://github.com/Sietsevdm/Re-View.git
cd Re-View
cp .env.example .env   # then fill in your values
docker compose up -d
```

To update later, run `git pull && docker compose up -d --build`.

## ⚙️ Configuration

| Variable | Required | What it does |
|---|---|---|
| `TAUTULLI_URL` | ✅ | How the container reaches Tautulli. Include a base URL such as `/tautulli` if you use one. |
| `TAUTULLI_API_KEY` | ✅ | Tautulli's API key. |
| `SESSION_SECRET` | ✅ | A long random secret used to sign cookies and encrypt saved sessions. Keep it stable across redeployments. |
| `TZ` | | Time zone for peak hours, days and streaks, e.g. `Europe/Amsterdam` ([list](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones)). Default `Europe/Amsterdam`. |
| `PORT` | | Port on the Docker host. Default `8080`. |
| `PLEX_URL` | | Your Plex server address for watched status. Pair with `PLEX_TOKEN` for bandwidth statistics, library additions and direct artwork fallback. |
| `PLEX_TOKEN` | | The server owner's Plex token. Used for server statistics and artwork. Viewer library reads use each viewer’s own Plex authorization. |
| `TMDB_READ_TOKEN` | | One TMDB API Read Access Token for all viewers. Enables TMDB as the primary artwork source. |
| `TMDB_API_KEY` | | Alternative TMDB v3 API key. The read token takes priority if both are set. |
| `TMDB_CACHE_MB` | `512` | Maximum size in MiB for public TMDB images on the persistent data volume. Set to `0` to bypass the disk cache. |
| `ADMIN_USERS` | | Extra admins: Plex usernames (not emails), comma-separated. The server owner is always admin. |
| `SILO_URL` | | Silo’s server URL as reachable from the container, including any reverse proxy prefix. |
| `SILO_API_KEY` | | Silo administrator account API key with `admin:monitor:read`. Required together with `SILO_URL`. |
| `SILO_LOGIN` | | Set to `true` to allow Silo sign-in and let viewers link their own accounts. Defaults to `false`. Requires both Silo settings above. |
| `SILO_PUBLIC_URL` | | Optional public HTTPS address of Silo for the approval link, e.g. `https://silo.example.com`. Include any base path. |
| `WATCHPATH_URL` | | Base address the container uses to reach [Watchpath](#connect-watchpath). Leave blank to disable the integration. |
| `WATCHPATH_PUBLIC_URL` | | Address viewers use to open Watchpath. Defaults to `WATCHPATH_URL`. |

### Connect Silo

1. On Silo, create an **administrator account API key** limited to `admin:monitor:read`. A profile key cannot read server-wide history. See the [Silo admin API](https://github.com/Silo-Server/silo-server/blob/main/docs/admin-api.md#playback-history).
2. Set `SILO_URL` to the address the container uses to reach Silo and `SILO_API_KEY` to the key. Use HTTPS for a remote server. In Portainer’s individual fields, enter each variable name without a trailing `=`.
3. To allow viewers to sign in with Silo and link their accounts, [enable Silo sign-in](#silo-sign-in). For server statistics alone, leave `SILO_LOGIN=false` and redeploy.

**What counts?** Re-View reads [finalized Silo sessions](https://github.com/Silo-Server/silo-server/blob/main/docs/admin-api.md#playback-history) for movies and episodes. Imported watched flags alone add no hours. Resuming an unfinished item within 24 hours in the same year continues the play. Incomplete plays under 30 seconds are skipped. Older sessions without measured watch time use the smaller of elapsed time and final position. A later rewatch counts again. For linked profiles, matching plays with the exact same start second, item, episode numbers where applicable and watch duration count once in **All servers**. Each server’s own view retains its original plays.

**Shared rankings.** Unlinked viewers appear separately. A verified link combines both profiles into one spot on the **All servers** leaderboard. Only the owner can open the full recap.

**Storage.** Keep the `review-data` Docker volume mounted at `/app/data`, including for Plex-only installations. Re-View uses account and profile IDs to store links, remember who has been offered linking and save [account settings](#account-settings) in `viewer-settings-v1.json`. Renaming a profile is safe. Changing `SILO_URL` or `TAUTULLI_URL` selects a separate set of links and prompts. Settings follow each provider’s URL, so disabling Silo preserves Plex privacy choices. Re-View also stores private bookmarks, quiz progress, spoiler and highlight preferences and the server’s cinema prices on that volume.

Re-View encrypts browser sessions and approved library credentials in `viewer-sessions-v1.json`. It saves Watchpath cards and the details needed to load their posters in separate `watchpath-guide-v1-*.json` files. Both use AES-256-GCM with separate keys derived from `SESSION_SECRET`. Keep this secret separate from the volume and its backups. When restoring an older backup, omit the session file and the Watchpath cache to avoid restoring signed-out sessions or outdated progress. Keep the link and settings files.

The Node process must be able to write to that directory. For a direct Node installation the default is `./data`, configurable with `RE_VIEW_DATA_DIR`. Run one instance per volume. Without `SESSION_SECRET`, direct Node installations keep sessions in memory only.

**Bandwidth.** [Silo Insights](https://github.com/Silo-Server/silo-server/blob/main/docs/admin-api.md#insights) estimates playback traffic for local and remote connections by UTC day. Proxy downloads may appear in playback traffic. Older versions can report a combined stream and download total, which Re-View labels separately. Plex reports remote streams only. No combined byte total is shown.

### Silo sign-in

Viewers can use their Silo account without a Plex account or a profile link. The server still needs the Plex and Tautulli setup above. **Every account on the configured Silo server can see the shared Leaderboard and Data pages when you enable this option.** Silo sign-ins always have viewer access, even if linked to a Plex admin.

1. [Connect Silo](#connect-silo) and use a current Silo release with [device sign-in](https://github.com/Silo-Server/silo-server/blob/main/docs/auth-api.md#device-sign-in) and [session binding](https://github.com/Silo-Server/silo-server/blob/main/docs/architecture/device-login.md#session-binding). Use HTTPS for Re-View and the connection to Silo.
2. Set `SILO_LOGIN=true` in Portainer or your `.env`. If Silo advertises an internal address, set `SILO_PUBLIC_URL` to the HTTPS address viewers use for Silo. Keep `SILO_URL` pointed at the server the container can reach.
3. Pull and redeploy the stack. In a private browser window, choose **Sign in with Silo**. Open Silo and approve Re-View using the code shown. If there is no **Open Silo** link, enter the code on your Silo server’s device activation page.
4. Return to Re-View. Choose a household profile if prompted. Re-View asks Silo to verify the PIN for a protected profile. A single unlocked profile opens automatically.

Your account password stays in Silo. Re-View verifies the household profile and its PIN policy. With [franchise progress](#connect-watchpath) enabled, Re-View saves the approved device credentials and any profile proof in encrypted storage. It updates the saved credentials when Silo refreshes them. Otherwise it requests device logout immediately after verification. Silo sign-in and library access last up to 30 days. Silo can require earlier approval if it revokes access or the profile’s PIN requirements change. Re-View never saves your PIN.

### Link your accounts

1. Sign in with your own Plex or Silo account. With [Silo sign-in](#silo-sign-in) enabled, each fresh Plex sign-in asks **Add Silo too?** before the homepage loads if your accounts are separate. Refreshing an existing session skips this step.
2. Choose **Sign in with Silo** to link your accounts or **Continue with Plex** to skip. If you start with Silo, the first sign-in with an unlinked profile offers **Sign in with Plex** or **Not now**.
3. Sign in to the other service. If Silo asks who’s watching, choose your own household profile and enter its PIN if required. Re-View links the two accounts automatically when verification succeeds.
4. Choose **All servers** and open **Linked profiles** on the homepage to see the breakdown. Use **Plex** or **Silo** beside the year to see each server separately.

You can link later from the **account menu** or choose **Sign in with Silo** on **My Re-View**, even with spoilers hidden. If an existing link needs renewed access to check Watchpath progress, the next Plex sign-in offers **Reconnect Silo** or **Continue to Re-View**. Either choice keeps your history combined.

After linking, a welcome message confirms the change. Open **Linked profiles** on the homepage to see each server’s contribution. Either sign-in now opens the same combined recap across all years. Each Plex account and Silo profile can belong to only one pair. Re-View never pairs people by name or email.

**Sharing a Silo account?** Anyone signed in to that household can select an unlocked profile. Protect each private profile with its own Silo PIN before linking so other household members cannot open its combined recap.

To separate your recaps, open the account menu, choose **Manage link → Unlink accounts** and confirm. Your original Plex and Silo histories stay intact.

### Connect Watchpath

**Explore with Watchpath** uses [Watchpath](https://github.com/Sietsevdm/watchpath) for the public franchise catalog, release order and links. Re-View reads your watched titles directly from your own media servers. No Watchpath sign-in or progress sharing is required for this shelf.

1. Set `WATCHPATH_URL` to an address the Re-View container can reach, including any proxy prefix. If both Re-View and viewers can reach `https://watchpath.example.com`, that one address is enough. For an internal address like `http://watchpath:8098`, set `WATCHPATH_PUBLIC_URL` to the HTTPS address viewers open.
2. Set `PLEX_URL` to the Plex server shared with your viewers. For Silo, use the existing server configuration and enable [Silo sign-in](#silo-sign-in). No extra permissions are needed on the Silo monitoring key.
3. Pull and redeploy. Sign in to **Re-View** and [link your accounts](#link-your-accounts) if you use both servers. Open **My Re-View** and look for **Watched status from Plex + Silo** or the name of your single library. **Refresh progress** rechecks the libraries. Selecting a franchise opens its Watchpath guide.

**Upgrading from personal sync?** Remove `WATCHPATH_SYNC_SECRET` from both stacks and redeploy both apps. Keep `WATCHPATH_URL` in Re-View. Existing verified links stay in place. If a Plex session was restored, choose **Reconnect Plex** on the shelf to restore library access without signing out. Under **Manage link**, reconnect the same Silo profile or Plex account as needed. You don’t need to unlink, change your Watchpath settings or run a Watchpath scan.

#### How progress works

The Collector uses your verified Re-View accounts. You can earn trophies without logging in to Watchpath. Opening a guide uses Watchpath’s own sign-in. For a dated trophy, Re-View needs a recorded finish of at least 90% for each movie and required episode. It uses the last of those first recorded finishes. An undated import can confirm progress without establishing a trophy year. An incomplete history or a season with an unknown episode count cannot earn a trophy.

When the server starts, it warms the public catalog, then checks current-year progress one browser session at a time. Re-View checks eligible sessions about every 30 minutes and skips fresh results. This requires an active sign-in and valid library permissions for the configured accounts. Other years load when requested. A sign-out or expired permission stops private preloading.

- **Unfinished franchises** counts movies and seasons in release order across all years and both verified accounts. Your selected year sets the order of the franchises. A movie finished in 2024 counts in your 2026 recap.
- **Watched status** includes imported or manually marked titles even without a recorded play. A watched copy on either server counts. Re-View combines distinct episodes across providers and checks the available episodes in each fully scanned season, even if an unrelated library request failed. Watched flags never add fictional plays or hours to your recap.
- **Playback history** fills in titles or episodes missing from a library and sources you haven't authorized. A recorded play needs at least 90% progress. History alone must cover the catalog’s expected episode count. If all the gaps are missing records, the franchise appears under **Unconfirmed progress**. **Unfinished franchises** requires an available movie or episode that the libraries show as unwatched.
- **Your next adventure** suggests up to three franchises, skipping ones you’ve started or finished. If playback history is incomplete, suggestions pause until it loads.

Re-View only fetches the public `catalog.json` from Watchpath. No viewer information, tokens or progress are sent to Watchpath. Opening a guide passes the franchise ID. Library checks are read-only and run separately from the recap. The public catalog is cached for six hours. Each history lookup has a 15-second limit and a 50,000-record cap.

The first successful check after upgrading saves your franchise cards. On later visits, including after a container update, **My Re-View** shows those cards immediately for the same browser session and year. After five minutes, the next visit updates them in the background. Partial library checks retry after one minute. **Refresh progress** rechecks playback history and connected libraries immediately.

Re-View keeps up to five recap years per browser until the sign-in expires, for at most 30 days. Signing out, reconnecting, changing linked accounts or losing library access invalidates the saved cards. The encrypted cache contains no raw playback history, library scans or credentials. If storage is unavailable, the cards stay in memory for up to 30 minutes.

Re-View checks the Plex server identity before reusing a saved server token. Silo reads use the approved profile. Access belongs to the browser session that verified each account. Signing out removes both services’ access for that session. Unlinking removes access to the second service across browsers. If access expires or you switch devices, Re-View still combines linked playback histories. Choose **Reconnect Plex** to renew Plex access in place. If you signed in with Silo, use **Manage link** for Plex and sign in again if the primary Silo session has expired.

### Artwork for everyone

The server saves public TMDB image bytes under `/app/data/tmdb-artwork-v1`. Requests for the same image and size share a download. The cache keeps up to 4,096 files, expires images after 30 days and respects the configured size budget. It keeps original-resolution backdrops. Plex images and viewer credentials stay out of this directory. A missing or unwritable cache falls back to normal downloads.


1. Copy your **API Read Access Token** from [TMDB API settings](https://www.themoviedb.org/settings/api).
2. In Portainer, open the Re-View stack and add `TMDB_READ_TOKEN` under **Environment variables**. Paste the token without a `Bearer` prefix. With Docker Compose, put it in your local `.env` file.
3. Choose **Pull and redeploy** in Portainer or run `docker compose up -d --build`. Viewers signing in with either provider can use TMDB artwork without a TMDB account.

Re-View requests posters and backdrops separately. It prefers a TMDB ID and can also match by IMDb, TVDB or an unambiguous title. When history alone cannot identify a title, Re-View checks the movie or series metadata in Tautulli for an external ID or release year. If the default image is missing or fails to load, it checks that title’s TMDB image gallery before trying Plex through Tautulli. It can also retry Plex directly when `PLEX_URL` and `PLEX_TOKEN` are set. Leave both TMDB settings blank to use Plex alone.

The homepage banner and full-screen recap request each TMDB backdrop at its original resolution. The result depends on the source image. Large originals use more bandwidth, so small preview cards use the 1280-pixel version. If an original fails to load or exceeds the 16 MiB image limit, Re-View tries the same frame at 1280 pixels before changing artwork. A reduced fallback is cached for five minutes.

The TMDB credit shows that a credential is configured. To check a specific image, open the browser’s Network panel, reload the page and inspect the `/api/img` response. `X-Artwork-Source` shows which service supplied the image. For TMDB backdrops, `X-Artwork-Size` shows `original` or `w1280`. When Plex supplies a fallback, `X-Artwork-Fallback` explains why. With TMDB enabled, the container also logs each fallback reason once until **Admin → Refresh data** or a restart.

| Fallback reason | What to check |
|---|---|
| `not-configured` or `credentials-rejected` | Check the token or API key in the stack settings, then redeploy. |
| `ambiguous-title` or `no-match` | Check the library match and series premiere or movie release year in Plex. |
| `no-image` | TMDB had no usable image of the requested kind. |
| `rate-limited`, `api-timeout`, `api-unavailable` or `image-unavailable` | Check the container’s access to TMDB and try again after the service recovers. |

The homepage counts all episodes towards their series. A movie wins a tie. Manual selection pauses the rotation, and reduced motion starts it paused. A title with only a poster gets a softened poster background. A single available title stays on screen.

The spotlight uses a title logo from the matching TMDB gallery when available. It displays the title as text while the logo loads, when a logo is missing or when TMDB is disabled. Your browser picks each poster’s accent colour locally.

### 🔑 Finding your settings

**`TAUTULLI_URL`**: the address you open Tautulli on, as seen **from the Docker host** (not from your laptop).
- Same machine or network: something like `http://192.168.1.10:8181`
- Same Docker network: `http://tautulli:8181` (the container name)
- Hosted somewhere else (a seedbox, VPS or Appbox): use its `https://` address
- Running Tautulli under a sub-path? Include it: `https://example.com/tautulli`

To test it, open this in a browser. It should answer with `"result": "success"` and your server's name:
`<TAUTULLI_URL>/api/v2?apikey=<TAUTULLI_API_KEY>&cmd=get_server_friendly_name`

**`TAUTULLI_API_KEY`**: in Tautulli go to **Settings → Web Interface**, scroll to **API**, tick **Enable API**, save, and copy the **API key**.

**`SESSION_SECRET`** is private to your Re-View installation. Generate it once and store it with your stack configuration.
- On Windows with PowerShell, use `$bytes = New-Object byte[] 32` followed by `[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)` and `[Convert]::ToBase64String($bytes)`.
- On Linux or macOS, use `openssl rand -hex 32`.

Changing this value signs everyone out and makes saved library credentials unreadable. Verified links and settings stay in place.

**`PLEX_URL`**: the address of your Plex Media Server, as seen from the Docker host.
- Plex on your own network: `http://192.168.1.10:32400`
- Plex hosted elsewhere (seedbox, Appbox, VPS) or behind a reverse proxy: use the **`https://`** address. Avoid plain `http://` over the internet, because your Plex token travels along with every request.

To test it, open `<PLEX_URL>/identity`. A working Plex address shows a small response with a `machineIdentifier`.

**`PLEX_TOKEN`**: must belong to the **server owner's** Plex account.
1. Open Plex Web and sign in as the owner.
2. Open any movie or episode, click **⋯ → Get Info → View XML**.
3. The address of the page that opens ends with `X-Plex-Token=...`. Everything after the `=` is your token.

Plex explains it here as well: [Finding an authentication token](https://support.plex.tv/articles/204059436-finding-an-authentication-token-x-plex-token/). Treat the token like a password: it gives full access to your Plex server.

### Reverse proxy and HTTPS

Re-View listens on port `8080` over plain HTTP. To reach it from outside your home, put it behind a reverse proxy with HTTPS (Nginx Proxy Manager, Traefik, Caddy, …) and make sure the proxy sends `X-Forwarded-Proto: https`, so the login cookie is marked `Secure`. Plex sign-in works on any address, so no extra Plex configuration is needed.

## 🔍 How it works

```
Browser ──► Re-View (Node, one container) ──┬──► Tautulli API  (Plex history, users, artwork)
   │                                       ├──► Silo v2 API   (optional history, profiles, traffic, sign-in)
   │                                       ├──► TMDB          (optional artwork, credits and origins)
   │                                       └──► Plex server   (optional stats and direct artwork)
   └── signs in at plex.tv or approves Re-View on the configured Silo server
```

- **`public/`** contains the interface, styles, fonts and PNG card generator. The live client handles both sign-in options and fetches one page at a time.
- **`server.js`** is a small Node server with **zero npm dependencies**. It handles sessions and permissions, keeps API credentials server-side, proxies posters and backdrops and caches answers.
- **`silo-login.js`** handles Silo device approval, household profile selection and PIN verification.
- **`stats.js`**: turns raw watch history into the yearly stats. Covered by tests (`npm test`).
- **`silo.js`** reads paginated Silo history, profiles and bandwidth. **`sources.js`** stores verified account links and profile settings and matches media across servers using provider IDs or an unambiguous title.
- **`watchpath.js`** combines the public catalog with viewer library flags from **`library-access.js`** and **`library-readers.js`** and lifetime playback from **`lifetime.js`**. **`watchpath-store.js`** restores saved franchise cards after updates.
- **`retrospective.js`** ranks releases, series completions, near finishes and monthly favourites. **`recommendations.js`** chooses personal suggestions and removes previously watched titles.
- **`artwork.js`** and **`tmdb.js`** look up artwork on demand, cache title matches across viewers and serve images through the signed-in session.
- **`dev/demo.js`**: a fake Tautulli and Plex for trying the app without a real server.

Good to know:
- The year picker starts with the current year and four previous years. Opening the archive adds recorded older years back to 2000. Each recap covers the history recorded by the selected servers.
- Private history reads allow up to 50,000 plays per source and time out after 15 seconds. The archive and title history flag partial results. A provider can only return history it still has.
- Re-View caches viewing history for 10 minutes and server records for 30 minutes. Use **Admin → Refresh data** to clear the server caches immediately.
- The first page load after a (re)start is slower, because a whole year of history is fetched once.
- Re-View only reads playback and library data from Tautulli, Plex and Silo.
- Movies and TV shows only; music is not included.

### Privacy and security
- Plex sign-in requires an account in Tautulli. Optional [Silo sign-in](#silo-sign-in) verifies the account and household profile on your Silo server. Only a signed-in Plex owner or a Plex username listed in `ADMIN_USERS` can access Admin.
- Linking requires signing in to both services. The Silo profile picker only shows profiles from the household that approved sign-in. Admin access grants no additional linking permissions.
- Your Tautulli, Plex and TMDB credentials stay on the server. With TMDB enabled, the server sends media IDs or title searches with the media type and available year to TMDB. The Director’s Chair, Around the World and The rabbit hole share movie and season details, including cast, crew, collections and countries of origin. The server fetches images on behalf of viewers. Viewer names, user IDs, playback times and Plex credentials stay out of those requests.
- Only the signed-in viewer can open their archive, recommendations and title history. Selecting a poster on the shared leaderboard still opens your own plays. TMDB can supply release dates, genres, series status, episode counts and related titles. Re-View filters recommendations locally.
- Signed-in viewers can see shared rankings and server records. [Account settings](#account-settings) control your public name, anonymity and participation in Taste Twin. The transcode ranking includes viewers with at least five plays.
- Data shows server-wide traffic. Plex records can include local viewing. The longest session can show a public name, title, duration and start time unless the viewer appears anonymously.
- Session cookies are signed and HTTP-only. Plex and Silo sign-ins both last up to 30 days. Linked libraries share the browser session’s original expiry, even if you reconnect later. Session records and approved library credentials are encrypted on disk. Viewing history stays in memory. Re-View saves verified links, linking prompt history and account settings separately.
- Never commit your `.env` file. It's already in `.gitignore`.

## 🛠️ Troubleshooting

| What you see | What to do |
|---|---|
| Deploy fails: *"required variable … is missing a value"* | Add that variable under the stack's Environment variables. |
| *"Sorry, you're not on this server's guest list"* | That Plex account isn't a user in Tautulli. In Tautulli, open **Users** and refresh the user list, then sign in again. |
| *"Login expired, try again"* | The sign-in took longer than 15 minutes, or cookies are blocked. Click **Sign in with Plex** again. |
| No **Admin** item in the menu | Sign in with Plex as the server owner or a user in `ADMIN_USERS`. Silo sessions always have viewer permissions. |
| *"Something broke. Check the server logs."* | Open the container's logs in Portainer. Usually `TAUTULLI_URL` or `TAUTULLI_API_KEY` is wrong; test them with the link in [Finding your settings](#-finding-your-settings). |
| Missing posters or backdrops | Check the [artwork fallback reason](#artwork-for-everyone) and the container's access to `api.themoviedb.org` and `image.tmdb.org`. For Plex fallback, verify Tautulli's connection under **Settings → Plex Media Server**. |
| Data page: *"Streamed data isn't set up yet"* | Add `PLEX_URL` and `PLEX_TOKEN`. |
| Data page: *"Plex refused the bandwidth statistics"* | The token isn't the owner's, or the server has no Plex Pass. Check that `<PLEX_URL>/identity` works. |
| Data page shows little or no data | Plex keeps bandwidth history for a limited time, and only remote streams count. |
| A server record card is missing | That part couldn't be fetched (for example on an older Tautulli version). The other cards still work. |
| Peak hours or days are off | Set `TZ` to your time zone. |
| New plays don't show up yet | Wait up to 10 minutes or choose **Admin → Refresh data**. |
| No server picker | Set `SILO_URL` and `SILO_API_KEY` and redeploy. Without both, the app continues in Plex mode. |
| No **Sign in with Silo** button | Check that `SILO_URL`, `SILO_API_KEY` and `SILO_LOGIN=true` are set on the running container. Sign out to see the button. |
| **Open Silo** is missing or points to an internal address | Set `SILO_PUBLIC_URL` to your viewer-facing HTTPS Silo address and redeploy. Start a new sign-in. |
| Silo is unavailable | Check that the container can reach `SILO_URL`, that the account key has `admin:monitor:read` and that the server supports v2 playback history and Insights. The combined view displays a warning when only Plex is available. |
| Missing Silo profile | Check which household approved the code. Cancel and restart with the correct Silo account. A single unlocked profile opens automatically. |
| No link option in the account menu | Enable `SILO_LOGIN=true` and redeploy. An existing pair shows **Manage link** instead. |
| An account is already linked | Sign in to your existing pair and choose **Manage link → Unlink accounts** before linking again. |
| Cannot save links or account settings | Check that the Node user can write to the `review-data` volume. |
| Reconnecting after every update | Check the [upgrade instructions](#updating), verify that `SESSION_SECRET` and the mounted volume stayed the same, and check container logs for session storage warnings. A revoked token or expired session still requires approval. |
| Watchpath catalog unavailable | Check that the Re-View container can read `<WATCHPATH_URL>/catalog.json` directly, without a redirect or login page. Re-View keeps the last working catalog in memory and retries on a recap request after a minute. |
| Franchise links open an internal hostname | Set `WATCHPATH_PUBLIC_URL` to the Watchpath address viewers can open and redeploy. |
| Progress shows a history estimate | Use **Reconnect Plex** to renew the current account without losing the Silo session. If Plex does not list the configured server, check that the viewer can access the server at `PLEX_URL`. Use **Refresh progress** to retry incomplete reads. |

## ❓ FAQ

**Is bandwidth shown per user?** Each total covers a whole server for the selected period. Plex counts remote traffic and Silo includes local traffic.

**Does it work for previous years?** Yes. Use the year picker on My Re-View, Leaderboard or Admin to select the current year or any of the four previous years.

**Why might Watchpath show different counts?** Re-View counts catalog entries in release order. A custom Watchpath order can split one season into several steps or include only the movies. Re-View checks the libraries authorized in this session. A missing library or title uses playback history. Watchpath may still be showing an older scan.

**Can users see each other’s stats?** Signed-in viewers can see the shared leaderboard and server records. Your full recap is private to you. Once linked, both of your accounts open that recap.

**Do I need Plex Pass?** The personal recap, leaderboard and Tautulli server records work without it. Plex bandwidth statistics require Plex Pass and the server owner’s token.

**Can I change the port?** Set `PORT`, e.g. `PORT=8095`, and open `http://<host>:8095`.

## 🧪 Try it locally

The demo runs a fake Tautulli and Plex with made-up users, plays and posters. No real server needed:

```bash
npm run demo
```

Open http://localhost:8181 and pick who to log in as (the demo skips the Plex sign-in; Sietse is the admin). The demo is not included in the Docker image.

Against your real Tautulli (and optionally Plex), without Docker:

```bash
TAUTULLI_URL=http://192.168.1.10:8181 TAUTULLI_API_KEY=xxx SESSION_SECRET=dev node server.js
```

Then open http://localhost:8080. Plex sign-in works on localhost too. Requires Node 20 or newer. Run the tests with `npm test`.

## 🙏 Inspiration

Re-View was inspired by these great projects:

- [plex-unwrapped](https://github.com/mihavidakovic/plex-unwrapped) by mihavidakovic
- [plex-rewind](https://github.com/RaunoT/plex-rewind) by RaunoT
- [Wrapperr](https://github.com/aunefyren/wrapperr) by aunefyren

## 📄 License

Re-View is available under the [MIT license](LICENSE).

The [Silo mark](https://github.com/Silo-Server/silo-server/blob/main/web/public/silo-mark.svg) © 2026 Silo Media L.L.C. identifies the Silo sign-in option. Silo and the Silo mark are trademarks of Silo Media L.L.C. See the [Silo trademark policy](https://github.com/Silo-Server/silo-server/blob/main/TRADEMARK.md).

---

<a href="https://www.themoviedb.org"><img src="public/assets/tmdb.svg" alt="TMDB" width="100"></a>

This product uses the TMDB API but is not endorsed or certified by TMDB.

<sub>Not affiliated with or endorsed by Plex Inc. or Tautulli. Plex is a trademark of Plex Inc.</sub>
