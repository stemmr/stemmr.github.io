# stemmr.xyz

Build the site into `public/`:

    uv run build.py

Preview it at http://localhost:4173:

    python3 -m http.server 4173 --directory public

## Add a post

1. Put a Markdown file or Jupyter notebook in `content/posts/`.
2. Add a `[[post]]` entry to `content/site.toml`.
3. Build again.

Notebooks are not run. Save them with their outputs, and those outputs are what gets published.

The bio is in `content/about.md`, and projects are listed in `content/site.toml`. The Projects page is hidden while `show_projects` is `false` there.

## Choose the owl

Three settings in `content/site.toml` decide what visitors see on the home page. Build again after changing them.

- `owl`: `"characters"` draws with real ASCII characters, such as `/`, `|` and `(`. `"strokes"` draws with short strokes that turn smoothly, in a finer grid.
- `scene`: `"branch"` shows the owl on a short branch. `"canopy"` runs the branch across the whole page, among leaves.
- `artifacts`: the objects around the owl, in any combination: `dna`, `vase`, `magnifier`, `books`, `sphere`, `crane`, `computer`, `violin`, `crab`. Use `[]` for none.

Artifacts appear where there is room. The single branch holds only two of those that stand, one on each side of the owl. Phones and narrow windows show the first two that hang and the first two that stand, with the crane between them and the crab passing by.

The local preview has buttons in the bottom right corner that switch all three. Its checklist says why an artifact isn't showing. Visitors don't see these buttons.

## Visitor statistics

The site can report visits to [Mixpanel](https://mixpanel.com), to [PostHog](https://posthog.com), or to both. Settings in `content/site.toml` control each. Build again after changing them.

Mixpanel:

- `mixpanel_token`: the project token from Mixpanel. Leave it empty to turn statistics off. The token appears in the source of every page, as Mixpanel intends, so it is not a secret.
- `mixpanel_region`: `"us"`, `"eu"` or `"in"`, matching where the Mixpanel project keeps its data. Mixpanel drops events sent to the wrong region.
- `mixpanel_autocapture`: `true` reports clicks and scrolling as well as page views. `false` reports page views only.
- `mixpanel_recordings`: the percentage of visits Mixpanel records as session replays. `0` records none.

PostHog:

- `posthog_token`: the project token from PostHog, which starts with `phc_`. Leave it empty to turn PostHog off. Like Mixpanel's, it appears in the source of every page and is not a secret.
- `posthog_region`: `"us"` or `"eu"`, matching where the PostHog project keeps its data.

What PostHog collects, such as session replays, is switched on and off in the PostHog project's own settings.

Local previews are never counted.
