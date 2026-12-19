# Re-View design preview

From the repository root, run `node dev/cinema/preview.js` and open [the preview](http://127.0.0.1:41827/). If the port is occupied, pass a different port after the script name. This uses only Node.js built-ins and binds to the local machine.

## Try the design

- Choose **Play Re-View** for a chapter-by-chapter recap. Use the arrow keys to navigate or choose **Chapters → Scroll through** for continuous reading. Reduced motion starts the player paused.
- Select a poster, switch between shows and movies, or expand the sections under **Explore your year**. Compare 2026 with 2025 using the year picker. Earlier years have no plays in the sample.
- The backdrop follows the movie or series with the most watch time in the selected year. Episodes count towards their series and a movie wins an exact tie. Compare Sietse’s [2025](http://127.0.0.1:41827/#2025) and [2026](http://127.0.0.1:41827/#2026) recaps or switch demo viewers. Select **Most watched** for the title’s details.
- See the eight bandwidth comparisons and four server records on [Data](http://127.0.0.1:41827/#data).
- Open [Bookends](http://127.0.0.1:41827/#bookends) or [Taste twin](http://127.0.0.1:41827/#taste-twin) directly to review the posters with playback paused.
- Select **Share card → Save image** for the 1080 × 1920 PNG. On supported devices, **Share** opens the system share sheet.
- Use the profile menu to try a viewer account or the inactive Ghost Account. Sietse is the sample admin. The admin view includes an example of a Tautulli refresh.

## Preview boundaries

All data is fictional. `sample.js` contains a snapshot of the demo generator and the project's statistics functions, using 18 December 2026 in Europe/Amsterdam as the reference date. Some repeat movie plays were reassigned before calculating the rankings so every active viewer has a different favourite across years. Year-to-date comparisons use this same cutoff. This preview simulates login, account roles and refresh locally. It contains every demo viewer's statistics, so never substitute private server data in this fixture.

Four generated panoramas cover the demo favourites. The [original desert image](../../public/assets/dunes.jpg) also appears on the sign-in screen. The [three additional backdrops](backdrops.md) and 23 alternate posters are generated samples. All titles in Bookends and Taste Twin have poster art. Other titles use typographic covers when no art is available. The fonts are served locally with their licenses under [`public/assets/`](../../public/assets/).

In the app, the opening screen requests the winning movie or series’ Plex background through the authenticated image proxy. If the title has no usable artwork a dark gradient remains visible. Bookends and Taste Twin load posters through the same proxy. The production container excludes this preview directory. The preview itself has no connection to Plex or Tautulli.
