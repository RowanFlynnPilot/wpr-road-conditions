# Road Conditions — Wausau Pilot & Review

Live winter road conditions, crashes and closures, traffic cameras and winter weather alerts for
Marathon County, every reported highway in the ten surrounding counties, and ten routes out of Wausau. Also: an hour-by-hour snow, wind and
temperature forecast for Wausau and each town along the routes, roadside sensor temperatures, highway
message boards and a radar layer. Data from 511 Wisconsin (WisDOT), the National Weather Service and the
Iowa Environmental Mesonet, refreshed every 10 minutes.

## Setup

1. Register for a developer key at https://511wi.gov/developers/doc
2. Add it to the repo as the Actions secret `WI511_KEY`
3. Repo Settings → Pages → Source: **GitHub Actions**
4. Push to `main`. The workflow fetches, builds and deploys.

## WordPress embed

Paste this into a Custom HTML block, from an Editor or Administrator account:

```html
<iframe title="Road conditions for Marathon County and the highways out of Wausau" src="https://rowanflynnpilot.github.io/wpr-road-conditions/" style="width:100%;border:0;" height="2600" loading="lazy"></iframe>
<script async src="https://rowanflynnpilot.github.io/wpr-road-conditions/embed.js"></script>
```

The snippet has **no inline JavaScript**. WPR's WordPress refuses to save a post with code inside a
`<script>` tag (its security layer blocks the save and the editor shows "Updating failed. The response
is not a valid JSON response"), so the code lives in `public/embed.js` and the snippet only points at
it. `embed.js` sizes the frame to the page, scrolls the article when the route graphic is tapped, and
passes `your-article-url#north` into the frame. `height` is only the placeholder before the first
report; if the frame stays 2600px tall, the script tag was stripped on save.

The same snippet, plus a no-script fallback, is served at `…/wpr-road-conditions/embed.txt` for
copying. `…/embed-test.html` shows it working in a 780px article column.

Link straight to one route with a hash: `…/wpr-road-conditions/#north` (`county`, `south`, `north`,
`west`, `east`, `fox-valley`). Add `?demo` to preview the sponsor slot.

See `CLAUDE.md` for architecture, local commands and the list of things to verify on the first real data pull.
