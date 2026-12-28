# Re-View design preview

From the repository root, run `node dev/cinema/preview.js` and open [the preview](http://127.0.0.1:41827/). If the port is occupied, pass a different port after the script name. This uses only Node.js built-ins and binds to the local machine.

## Try the design

[Play the poster finale](http://127.0.0.1:41827/#finale) to see the 12-second logo assembly and its transition into the credits. The sample uses 30 titles across hundreds of tiles. Try the [poster wall and chapter tour](http://127.0.0.1:41827/#reel) to explore the new layouts, trophy shelf and opening sequence. The preview uses fictional viewing histories and times. Select **My Re-View** for the full interactive dashboard.

Open the [cinema preview](http://127.0.0.1:41827/#encore) for four new chapters, the quiz and genre lighting. Fold **Chapter highlights** or page through four at a time. Close a recap halfway and choose **Resume** after refreshing the same tab. Turn on **Spoiler-free** to hide the dashboard until the last chapter. The demo uses fictional plays, including an illustrative 24-person audience for **The hidden gem**. Try changing **Cinema prices** before visiting **The box office**. Price edits reset on reload.

Open the [guided preview](http://127.0.0.1:41827/#premiere) to browse the new chapters with fictional histories. Select **Living backdrops** to switch between rain and dust, or **Projector** to replay the loading animation. **Achievements** and **Your viewing personality** each have five examples. Choose **Quiz** to try all three questions together. On the regular homepage, **Play with quiz** spreads those questions through the full recap.

- Choose **60s cut** to play highlights or **Play Re-View** for the full recap. Use the homepage arrows to compare backdrop framing and accent colours.
- During playback, let the controls fade away for three seconds. Move the pointer or tap to reveal them.
- Try [Time machine](http://127.0.0.1:41827/#time-machine), [The one that got away](http://127.0.0.1:41827/#the-one-that-got-away), [Your biggest discovery](http://127.0.0.1:41827/#your-biggest-discovery) and [Your viewing evolution](http://127.0.0.1:41827/#your-viewing-evolution). Select another month to compare favourites.
- Open the [archive](http://127.0.0.1:41827/#archive), choose a year and select a top poster. The sample uses fictional play dates. Open **After the credits** for sample picks. Use the two-server demo for linked play records and working Watchpath guide links.
- In **Chapter highlights**, try the three cast and crew tabs, select a country on the map, explore the marathon timeline or check your personality. **On this day** appears below the top five. These examples use a fictional local history and sample credits.
- Switch between **Server** and **Graveyard** at the same level. Use **Motion** to compare each scene with the still artwork. Pausing playback also pauses the effects. In scrolling mode, only visible illustrations animate. If your device requests reduced motion, animations start turned off.
- Compare [all five graveyard scenes](http://127.0.0.1:41827/#graveyard-preview). Choose a count to see the cemetery fill up. The recap uses the number of movie plays stopped before halfway, with an empty clearing at zero. Viewers who only watched TV skip the chapter.
- Compare [all five transcode illustrations](http://127.0.0.1:41827/#transcode-preview). Choose a range to preview how the chapter looks when that share of 500 sample plays requires transcoding. The regular recap chooses the artwork automatically.
- Choose **Play Re-View** for a chapter-by-chapter recap. Use the arrow keys to navigate or choose **Chapters → Scroll through** for continuous reading. Reduced motion starts the player paused.
- Select a **Chapter highlight** to jump to that chapter. Open **All chapters** to compare **Map** and **List**, then choose **Resume** to continue. Visits stay in the current page for each viewer and year.
- Under **Your top 5**, switch between shows and movies or select **…** beside a title. Quick view shows the watch time and the percentage represented by the coloured line under the poster. Select **View details** for the full poster or press Escape to close.
- The spotlight alternates every eight seconds between the top movie and TV show. Choose an arrow or indicator to pause on a title, then press play to resume. Reduced motion starts it paused. Select the title to open its details. Compare Sietse’s [2025](http://127.0.0.1:41827/#2025) and [2026](http://127.0.0.1:41827/#2026) recaps or switch demo viewers to see whose favourite comes first. The preview uses local lettering. The live app can load title logos from TMDB.
- Open [Data](http://127.0.0.1:41827/#data) and pick a year from the chart, list or menu. Compare [2024](http://127.0.0.1:41827/#data/2024) with [2025](http://127.0.0.1:41827/#data/2025) to see the monthly breakdown, eight fun facts and server records change together. Sample play history begins in 2025. Choose **All time** to return to the overview.
- Open [Bookends](http://127.0.0.1:41827/#bookends) or [Taste twin](http://127.0.0.1:41827/#taste-twin) directly to review the posters with playback paused.
- Open the [three-chapter preview](http://127.0.0.1:41827/#chapter-preview) to see Biggest binge, Transcode shame and The graveyard. Select a poster to see how long you watched that title on your busiest day. Choose **All chapters** to return to the full recap.
- Select **Share card → Save image** for the 1080 × 1920 PNG. On supported devices, **Share** opens the system share sheet.
- Use the profile menu to try a viewer account or the inactive Ghost Account. Sietse is the sample admin. The admin view includes an example of a Tautulli refresh.

## Preview boundaries

All data is fictional. `sample.js` contains a snapshot of the demo generator and the project's statistics functions, using 18 December 2026 in Europe/Amsterdam as the reference date. Some repeat movie plays were reassigned before calculating the rankings so every active viewer has a different favourite across years. Year-to-date comparisons use this same cutoff. This preview simulates login, account roles and refresh locally. It contains every demo viewer's statistics, so never substitute private server data in this fixture.

Four generated panoramas cover the demo favourites. The [original desert image](../../public/assets/dunes.jpg) appears in the demo when Dune Part Two is in the spotlight. The [three additional backdrops](backdrops.md), [chapter illustrations](chapters.md) and alternate posters are generated samples. All titles in Bookends, Taste twin and Biggest binge have poster art. The binge posters show up to three distinct titles ranked by time watched on that day. The headline includes the entire day's viewing. Other titles use typographic covers when no art is available. The fonts are served locally with their licenses under [`public/assets/`](../../public/assets/).

In the app, [one optional TMDB credential](../../README.md#artwork-for-everyone) enables TMDB posters and backdrops for all viewers. Each missing image falls back to Plex. If neither source has a backdrop, Re-View tries the title’s poster. The production container excludes this preview directory. The preview has no connection to TMDB, Plex or Tautulli.

The offline credits use posters in place of headshots. The gallery shows the same sample credits with TMDB portraits. The interactive map uses [Natural Earth country boundaries](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.1/geojson/ne_110m_admin_0_countries.geojson). To rebuild it, download that GeoJSON file and run `node dev/cinema/countries.js ne_110m_admin_0_countries.geojson` from the repository root.

## The Year in Film

The [sign-in image](../../public/assets/year-in-film-2026.jpg) combines an illustrated film reel with movie backdrops and posters from six 2026 releases. The app serves one static image to everyone and draws the dust and glints on a separate layer. The page makes no viewer-specific artwork requests before sign-in.

The foreground features [The Odyssey](https://www.universalpicturesathome.com/movies/the-odyssey-2026), [Spider-Man: Brand New Day](https://www.themoviedb.org/movie/969681-spider-man-brand-new-day), [Project Hail Mary](https://www.themoviedb.org/movie/687163-project-hail-mary) and [Avengers: Doomsday](https://movies.disney.com/avengers-doomsday). The upper loop pairs [Toy Story 5](https://movies.disney.com/toy-story-5) with [The Super Mario Galaxy Movie](https://www.universalpicturesathome.com/movies/the-super-mario-galaxy-movie). Movie artwork belongs to the respective rights holders.
