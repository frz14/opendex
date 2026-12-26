# Contributing

Bug fixes, new venues and better fake-coin checks are all welcome. For anything large, open an issue first so nobody does the work twice.

```sh
npm install
npm test        # Node's test runner. The Lean comparison is skipped if Lean isn't installed
npm run dev     # http://localhost:8787/app?mock=1 for sample data
```

- **A bug fix comes with a test that fails without it.**
- **No new dependencies** without a reason in the pull request. The project has one, wrangler, and only for development.
- **No build step.** The browser runs the files in `public/` as they are.
- **Rules in two places.** The proved rules live in `src/rules.js` and `lean/Opendex/Rules.lean`. Change both and run `lake build`.
- **Nothing that sells placement.** Trending and the lists take no payment input of any kind.
- **Text from the chain is hostile.** Coin names, links and descriptions come from strangers. Use `textContent`, never `innerHTML`.
- **UI changes** follow [DESIGN.md](DESIGN.md) and come with a screenshot at desktop width and at 375 px.
- **Never commit a key.** `.dev.vars` stays on your machine.
