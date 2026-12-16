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

The bio is in `content/about.md`, and projects are listed in `content/site.toml`.

## Choose the owl

The owl on the home page has two looks. Set the one visitors see in `content/site.toml`, then build again:

- `owl = "characters"`: real ASCII characters, such as `/`, `|` and `(`
- `owl = "strokes"`: short strokes that turn smoothly, in a finer grid

The local preview has a button in the top right corner that switches between them. Visitors don't see it.
