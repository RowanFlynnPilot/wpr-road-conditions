# Road Conditions — Wausau Pilot & Review

Live winter road conditions, crashes and closures, traffic cameras and winter weather alerts for
Marathon County and the main routes out of Wausau. Also: an hour-by-hour snow, wind and
temperature forecast for Wausau and each town along the routes, roadside sensor temperatures, highway
message boards and a radar layer. Data from 511 Wisconsin (WisDOT), the National Weather Service and the
Iowa Environmental Mesonet, refreshed every 10 minutes.

## Setup

1. Register for a developer key at https://511wi.gov/developers/doc
2. Add it to the repo as the Actions secret `WI511_KEY`
3. Repo Settings → Pages → Source: **GitHub Actions**
4. Push to `main`. The workflow fetches, builds and deploys.

## WordPress embed

```html
<iframe id="wpr-roads" src="https://rowanflynnpilot.github.io/wpr-road-conditions/"
        title="Road conditions" width="100%" height="2600"
        style="border:0" loading="lazy"></iframe>
<script>
  // The page reports its own height, so the frame never shows a scrollbar or a gap.
  window.addEventListener("message", function (event) {
    if (event.origin !== "https://rowanflynnpilot.github.io") return;
    if (!event.data || event.data.source !== "wpr-road-conditions") return;
    document.getElementById("wpr-roads").style.height = event.data.height + "px";
  });
</script>
```

The `height` attribute is only the fallback for the moment before the first message arrives.

Link straight to one route with a hash: `…/wpr-road-conditions/#north` (`county`, `south`, `north`,
`west`, `east`, `fox-valley`). Add `?demo` to preview the sponsor slot.

See `CLAUDE.md` for architecture, local commands and the list of things to verify on the first real data pull.
