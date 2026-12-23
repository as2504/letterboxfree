# letterboxfree

Free all-time stats, yearly stats and a Wrapped, made from Letterboxd data.

Live at [letterboxfree.sumitsk.in](https://letterboxfree.sumitsk.in). Created by [Sumit](https://sumitsk.in).

Not affiliated with Letterboxd. The layout is a black, single-screen app: a strip of
tiles on the left picks the section, and any name or count opens the full list of films behind it. Its visual reference is [Seriti Films](https://www.seriti.tv/), an Awwwards Site of the Day.

## Run it

Needs Node 20.6 or newer. There is nothing to install.

    npm run dev     # http://localhost:3000
    npm test

## Where the data comes from

| Source | What it gives | Limits |
| --- | --- | --- |
| "Get my stats" with the browser extension | Everything: watched films, diary, ratings, likes | Own account only, on a computer; must be logged in at letterboxd.com |
| Username (public RSS feed) | The latest diary entries, with posters | About 10 films when tested in December 2026 |
| Wikidata | Cast, crew, genres, themes, countries, languages, runtime, awards, critics' scores, people's gender and birth year | No key needed; entries can be missing or wrong |
| Wikipedia | Posters | About 97% of the test library; low resolution, and they belong to their owners |
| Wikimedia Commons | Portraits | About three in four people have one |
| TMDB (optional) | Better posters and credits, plus TMDB members' averages | Only tested with mocked responses so far. Needs a free `TMDB_API_KEY`; copy `.env.example` to `.env` |

Letterboxd's profile pages sit behind a bot check, so letterboxfree doesn't scrape them.

The extension (`extension/`) requests the member's own export once per click, with the sign-in already in their browser,
and passes it to the letterboxfree tab. It only runs on letterboxd.com and letterboxfree, and stores nothing. To try it,
open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick the `extension` folder.

The export is read in the browser. Only titles, years and TMDB ids go to `/api/films`, unless the member chooses
"Use on my phone": then their film history is saved in Supabase, filed under a hash of a private link that a QR code carries
to the phone. Each visit, and a daily job, adds new entries from their public feed. "Delete my data" removes it.

To turn that on, run `supabase.sql` in a Supabase project and set `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `CRON_SECRET`.
The same database keeps film details, so a film one visitor has looked up loads quickly for the next.

A first visit looks up about 6 to 10 films a second. Results are kept in the browser (IndexedDB) after every batch,
so later visits are instant. "You and the critics" compares with critics, not Letterboxd members, whose averages
aren't available here.

## Layout

- `public/`: the site. `stats.js` holds all the maths and has no DOM code.
  `world.js` is the map, generated from Natural Earth (public domain).
- `api/`: `feed`, `films`, `library` (saved histories) and `refresh` (the daily job), written as Vercel functions.
- `lib/`: feed parsing, the database, and the Wikidata and TMDB lookups.
- `server.js`: local dev server that runs the same `public/` and `api/`.
