# Contributing

Thanks for looking at this. It is a working mosquito-surveillance system
deployed in Ghana, not a demo, so a few of the rules below exist because of
real incidents rather than taste.

## Layout

One repository, two applications:

- `mosquito_dashboard_be/` — FastAPI, PostgreSQL, MQTT ingestion
- `mosquito_dashboard_fe/` — Next.js dashboard

Each has its own README with setup instructions. Start there.

## Running the tests

Backend:

```bash
cd mosquito_dashboard_be
uv sync --frozen
uv run pytest -q
```

Frontend:

```bash
cd mosquito_dashboard_fe
npm ci
npx next typegen && npx tsc --noEmit && npm run lint && npm run build
```

CI runs exactly these, filtered by which directory you touched. Workflows live
in `.github/workflows/` at the repository root — not in either subdirectory,
where GitHub would ignore them.

## Never invent data

The most important rule here. This dashboard reports disease-vector
surveillance, and people make decisions from it.

- Do not zero-fill a gap. A trap that reported nothing is not a trap that
  counted zero mosquitoes, and the difference matters epidemiologically.
- Do not backfill, interpolate or estimate a reading that does not exist.
- Do not use plausible-looking numbers as placeholders, in code, fixtures,
  screenshots or documentation.

If a value is unknown, the honest answer is to show that it is unknown. When
you hit a case where that is awkward, raise it in an issue rather than
inventing something to fill the space.

The model's confidence score is a confidence score, not accuracy. Do not label
it as accuracy in the UI.

## Commits

Explain *why*, not *what* — the diff already says what. If a change is
non-obvious, or if you chose one approach over an apparently simpler one, that
reasoning belongs in the commit message. A reader six months from now is the
audience.

## Security

Do not open a public issue for a vulnerability. See [SECURITY.md](SECURITY.md).

## Licence

Contributions are accepted under the MIT Licence; see [LICENSE](LICENSE).

One dependency note, if licensing matters to you: `react-leaflet` and
`@react-leaflet/core` are released under the Hippocratic Licence 2.1, which is
not OSI-approved. The project's own code is MIT.
