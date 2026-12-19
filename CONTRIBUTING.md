# Contributing to Multi-Repo Git Review

Use Node.js 20+, Git and a temporary local workspace. The plugin runs directly from source. Keep runtime code dependency-free and use synthetic repositories and chat names in fixtures and screenshots.

Run these checks from the repository root. Set CHROME to your Chromium executable if google-chrome is unavailable.

```sh
node --test tests/*.mjs
node scripts/preview.mjs
node scripts/preview.mjs --ru
"$ORCA_CLI_COMMAND" plugin validate .
```

The worker tests use real Git and a simulated Orca host. The browser test renders both views with synthetic data. Update i18n.js alongside UI changes. Include reproduction steps, expected behavior and tests in a pull request. Explain any new permissions and redact sensitive paths or chat content from reports.

See the [release checklist](docs/RELEASE.md) for manual checks.
