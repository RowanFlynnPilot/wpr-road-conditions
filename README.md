# Road Conditions — Wausau Pilot & Review

Live winter road conditions, crashes and closures, traffic cameras and winter weather alerts for
Marathon County and the main routes out of Wausau. Data from 511 Wisconsin (WisDOT) and the
National Weather Service, refreshed every 10 minutes.

## Setup

1. Register for a developer key at https://511wi.gov/developers/doc
2. Add it to the repo as the Actions secret `WI511_KEY`
3. Repo Settings → Pages → Source: **GitHub Actions**
4. Push to `main`. The workflow fetches, builds and deploys.

## WordPress embed

```html
<iframe src="https://rowanflynnpilot.github.io/wpr-road-conditions/"
        title="Road conditions" width="100%" height="1800"
        style="border:0" loading="lazy"></iframe>
```

See `CLAUDE.md` for architecture, local commands and the list of things to verify on the first real data pull.
