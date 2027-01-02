# Mandarin sentence cards

Learn the 2,500 most common Mandarin words, one new word per sentence, with Anki-style reviews, recorded audio, and 57 short grammar lessons whose examples become review cards.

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
| `cards.json` | The deck, in teaching order |
| `grammar.json` | The lessons and their example sentences |
| `audio/` | Ten cards to a file: `NNNc` the deck, `hNN` grammar. `NNN`, `NNNb` and `gNN` are older recordings, kept for devices still on an older version |
| `tests/` | `node tests/srs.test.js`, then `day.test.js`, `grammar.test.js` and `github.test.js` (need Playwright) |

The site is served from the `gh-pages` branch. Run `sh tests/stamp.sh` before committing a change, so devices fetch the new version. A card's position in `cards.json` is its key in saved progress: edit in place or append, never reorder or delete. Grammar card *n* is saved under 5000 + *n* and follows the same rule. Give a changed recording a new file name, because devices keep audio by name.

## Credits

Word order blends SUBTLEX-CH film subtitle counts and wordfreq. All grammar examples and the deck sentences that carry a `src` field (sentence number and author) are from [Tatoeba](https://tatoeba.org), written by contributors who list Chinese as their native language, under [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/). Some were converted from traditional to simplified characters. The remaining sentences, the lesson explanations and most of the English are by Claude and have not been checked by a native speaker. Single words are spoken by native speakers wherever a free recording exists (about 2,250 of 2,500), trimmed and levelled from [Audio-CMN](https://github.com/hugolpz/audio-cmn), and those recordings stay under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/):

- Audio-CMN (CC BY-SA 4.0, 2015), Yue Tan, Nicolas Vion, Hugo Pierre Lopez (most words)
- Audio-CMN (CC BY-SA 4.0, 2015), Chen Wang, Hugo Pierre Lopez (a few single characters)

The other words and all sentences are computer generated with Qwen3-TTS (Apache 2.0), voice Serena, and were checked by speech recognition and pitch analysis, not by a native listener.

Fonts: LXGW WenKai (a subset) and Figtree, both under the SIL Open Font License in `fonts/`.
