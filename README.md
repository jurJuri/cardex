# Cardex

A personal Pokémon card collection app for the phone. Scan a card, see its price, keep track of
what you own. English, Italian and Japanese cards. No server, no fees.

- **Site**: `site/`, plain HTML, CSS and JavaScript with no build step.
- **Your data**: stays in the browser. Optional backup to a secret GitHub Gist (Settings in the app).
- **Scanner**: runs on the phone. `cards.onnx` turns the camera picture into a fingerprint that is
  compared with every card; `lang.onnx` tells English print from Italian.
- **Daily job**: `.github/workflows/daily.yml` refreshes prices, adds new cards and publishes the
  result to the `gh-pages` branch, which GitHub Pages serves.

## Run it on a computer

    node tools/serve.mjs          # then open http://localhost:5177

`site/data/` is generated, and is not in this branch. Copy it from `gh-pages`, or build it:

    cd tools && npm ci && cd ..
    node tools/sync.mjs state && node tools/build.mjs state site && node tools/fingerprints.mjs state site

## Sources

Card data and pictures: [TCGdex](https://tcgdex.dev). Prices: Cardmarket price guide and TCGplayer
through [tcgcsv](https://tcgcsv.com). Sprites and names: [PokeAPI](https://pokeapi.co).
A fan project, not connected to Nintendo, Creatures, GAME FREAK or The Pokémon Company.
