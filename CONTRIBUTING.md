# Contributing

Fixes and ideas are welcome.

1. Fork the repository and create a branch.
2. Run `npm install`, then `npm start`.
3. Make your change. Reload the page to see changes in `public/`; restart for changes in `src/`.
4. Run `npm run lint` and `npm test`, and add a test if you changed how something behaves.
5. Open a pull request that says what changed and why.

A few things to keep in mind:

- **No build step.** The page is plain HTML, CSS and JavaScript, and Express is the only dependency.
- **Never trust what comes in.** Responses, imported files and backups go through `DOM.escapeHTML` before they reach the page.
- **Keep numbers exact.** Use `JsonText` to format JSON. `JSON.parse` rounds large ids.
- **Keep saved work working.** People's requests live in their browser, so don't rename storage keys, and keep reading old backup files.
