# letterboxfree

Free all-time stats, yearly stats and a Wrapped, made from Letterboxd data.

Not affiliated with Letterboxd. The layout is a black, single-screen app: a strip of
tiles on the left picks the section, and any name or count opens the full list of films behind it. Its visual reference is [Seriti Films](https://www.seriti.tv/), an Awwwards Site of the Day.

## Run it

Needs Node 20.6 or newer. There is nothing to install.

    npm run dev     # http://localhost:3000
    npm test

## Where the data comes from

| Source | What it gives | Limits |
| --- | --- | --- |
| "Get my stats" bookmark | Everything in the export below, in one click on letterboxd.com | Own account only; must be logged in there |
| Export ZIP | Everything: watched films, diary, ratings, likes | Members can only export their own account |
| Username (public RSS feed) | The latest diary entries, with posters | About 10 films when tested in December 2026 |
| Wikidata | Cast, crew, genres, themes, countries, languages, runtime, awards, critics' scores, people's gender and birth year | No key needed; entries can be missing or wrong |
| Wikipedia | Posters | About 97% of the test library; low resolution, and they belong to their owners |
| Wikimedia Commons | Portraits | About three in four people have one |
| TMDB (optional) | Better posters and credits, plus TMDB members' averages | Only tested with mocked responses so far. Needs a free `TMDB_API_KEY`; copy `.env.example` to `.env` |

Letterboxd's profile pages sit behind a bot check, so letterboxfree doesn't scrape them.

The bookmark (`public/bookmark.js`) requests the member's own export once per click and passes it
between browser tabs with `postMessage`, checking the origin on both sides.

The ZIP is parsed in the browser and never uploaded. Only titles, years and TMDB ids go to `/api/films`.

A first visit looks up about 6 to 10 films a second. Results are kept in the browser (IndexedDB) after every batch,
so later visits are instant. "You and the critics" compares with critics, not Letterboxd members, whose averages
aren't available here.

## Layout

- `public/`: the site. `stats.js` holds all the maths and has no DOM code.
  `world.js` is the map, generated from Natural Earth (public domain).
- `api/`: two endpoints, `feed` and `films`, written as Vercel functions.
- `lib/`: feed parsing and the Wikidata and TMDB lookups.
- `server.js`: local dev server that runs the same `public/` and `api/`.
