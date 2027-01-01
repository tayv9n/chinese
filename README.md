# Mandarin sentence cards

Learn the 2,500 most common Mandarin words, one new word per sentence, with Anki-style reviews and recorded audio.

**App:** https://tayv9n.github.io/chinese/

## Where progress lives

- On each device, so the app opens and works with no connection.
- In a secret gist on your GitHub account (`mandarin-cards-progress.json`). GitHub keeps every earlier version.
- In any backup file you save from Settings.

A second, public gist (`mandarin-cards-login.json`) holds the app's GitHub key, encrypted with your app password. That is how a new device signs in with only a username and password. The key can only read and write gists. To cut it off, delete it at https://github.com/settings/personal-access-tokens.

Nothing in this repository contains progress, keys or passwords.

## Files

| File | What it does |
|---|---|
| `index.html`, `app.js` | Screens, study session, sound, syncing |
| `srs.js` | Review scheduling (SM-2, as in Anki) |
| `github.js` | Sign-in and storage on GitHub |
| `sw.js` | Keeps the app and recordings on the device |
| `cards.json`, `audio/` | The deck. Each audio file holds ten cards |
| `tests/` | `node tests/srs.test.js`, `node tests/github.test.js` (needs Playwright) |

The site is served from the `gh-pages` branch. Run `sh tests/stamp.sh` before committing a change, so devices fetch the new version. A card's position in `cards.json` is its key in saved progress: edit in place or append, never reorder or delete.

## Credits

Word order blends SUBTLEX-CH film subtitle counts and wordfreq. Sentences and translations were written by Claude and have not been checked by a native speaker. Voices are computer generated with Kokoro (Apache 2.0). Fonts: LXGW WenKai (a subset) and Figtree, both under the SIL Open Font License in `fonts/`.
