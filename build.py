# /// script
# requires-python = ">=3.11"
# dependencies = ["jinja2", "markdown-it-py", "mdit-py-plugins", "pygments", "latex2mathml"]
# ///
"""Build the site into public/. Run with: uv run build.py

Notebooks are never executed. Their saved outputs are used as they are, so a
missing package on the build machine can't put a traceback on the page.
"""
import html
import json
import re
import shutil
import tomllib
from email.utils import format_datetime
from datetime import datetime, time, timezone
from pathlib import Path

from jinja2 import Environment, FileSystemLoader
from latex2mathml.converter import convert as latex_to_mathml
from markdown_it import MarkdownIt
from mdit_py_plugins.anchors import anchors_plugin
from mdit_py_plugins.dollarmath import dollarmath_plugin
from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import get_lexer_by_name
from pygments.util import ClassNotFound

ROOT = Path(__file__).parent
OUT = ROOT / "public"
ANSI = re.compile(r"\x1b\[[0-9;]*m")


def render_math(tex, options):
    # Shorthands that KaTeX accepts but plain LaTeX does not.
    tex = tex.replace(r"\newline", r"\\").replace(r"\bold", r"\mathbf")
    tex = re.sub(r"\\R(?![a-zA-Z])", r"\\mathbb{R}", tex)
    mathml = latex_to_mathml(tex, display="block" if options["display_mode"] else "inline")
    # Browsers only stretch a bracket around a matrix when told which side it is on.
    mathml = re.sub(r"<mo>([^<]+)</mo><mtable", r'<mo form="prefix" stretchy="true">\1</mo><mtable', mathml)
    return re.sub(r"</mtable><mo>([^<]+)</mo>", r'</mtable><mo form="postfix" stretchy="true">\1</mo>', mathml)


def render_code(code, lang="python", _attrs=None):
    try:
        lexer = get_lexer_by_name(lang or "text")
    except ClassNotFound:
        lexer = get_lexer_by_name("text")
    return f'<pre class="code"><code>{highlight(code, lexer, HtmlFormatter(nowrap=True))}</code></pre>'


md = (
    MarkdownIt("commonmark", {"html": True, "highlight": render_code})
    .enable("table")
    .use(dollarmath_plugin, renderer=render_math, double_inline=True)
    .use(anchors_plugin, min_level=2, max_level=3)
)


# --- Attention patterns -----------------------------------------------------

def attention_widget(tokens, heads, layer, head, query, label):
    """A sentence whose words are shaded by how much `query` attends to each.

    `heads` maps a head number to its query-by-key matrix. The starting state is
    rendered here, so it reads correctly without JavaScript.
    """
    weights = heads[head][query]

    def button(i, text):
        pressed = "true" if i == query else "false"
        return (
            f'<button type="button" data-i="{i}" aria-pressed="{pressed}" '
            f'tabindex="{0 if i == query else -1}" style="--w:{weights[i]:.3f}">{html.escape(text)}</button>'
        )

    # Each sentence gets its own line, and pieces of one word stay together.
    lines, line = [], []
    for i, token in enumerate(tokens[1:], start=1):
        if token.startswith(" ") or not line:
            line.append("")
        line[-1] += button(i, token.strip())
        if token == ".":
            lines.append(line)
            line = []
    if line:
        lines.append(line)
    body = "".join(
        '<p class="att-line">' + "".join(f'<span class="word">{w}</span>' for w in words) + "</p>"
        for words in lines
    )

    data = {
        "layer": layer, "head": head, "query": query,
        "tokens": ["the start marker", *(t.strip() for t in tokens[1:])],
        "heads": {h: [[round(v, 3) for v in row] for row in m] for h, m in heads.items()},
    }
    picker = '<div class="att-heads" role="group" aria-label="Attention head"></div>' if len(heads) > 1 else ""
    return (
        f'<figure class="attention" data-attention>{picker}'
        f'<div class="att-text" role="group" aria-label="{html.escape(label)}">'
        f'<p class="att-line att-start">{button(0, "start")}</p>{body}</div>'
        f'<p class="att-readout" aria-live="polite"></p>'
        f'<script type="application/json">{json.dumps(data, separators=(",", ":"))}</script></figure>'
    )


def read_attention(source):
    match = re.search(r"AttentionPatterns,\s*(\{.*\})\s*\)\s*</script>", source, re.S)
    if not match:
        return None
    data = json.loads(match.group(1))
    return data["tokens"], dict(enumerate(data["attention"]))


def strongest_head(heads, offset):
    """The head that puts the most weight `offset` positions back, on average."""
    def score(matrix):
        rows = range(max(offset, 1), len(matrix))
        return sum(matrix[q][q - offset] for q in rows) / len(rows)
    return max(heads, key=lambda h: score(heads[h]))


# --- Notebook outputs -------------------------------------------------------

def heatmap(z):
    n, cell = len(z), 30
    cells = "".join(
        f'<rect x="{x * cell + 25}" y="{y * cell + 1}" width="{cell - 2}" height="{cell - 2}" rx="3" '
        f'style="--w:{v:.3f}"><title>Query {y}, key {x}: {v:.0%}</title></rect>'
        for y, row in enumerate(z) for x, v in enumerate(row)
    )
    labels = "".join(
        f'<text x="{i * cell + 24 + cell / 2}" y="{n * cell + 16}" text-anchor="middle">{i}</text>'
        f'<text x="16" y="{i * cell + cell / 2 + 4}" text-anchor="end">{i}</text>'
        for i in range(n)
    )
    return (
        f'<figure class="heatmap"><svg viewBox="0 0 {n * cell + 24} {n * cell + 22}" role="img" '
        f'aria-label="Attention by position. Weight sits just below the diagonal.">{cells}{labels}</svg>'
        "<figcaption>Query position (rows) against key position (columns), first 10 of each. "
        "Stronger color means more attention.</figcaption></figure>"
    )


def render_output(output):
    if output["output_type"] == "error":
        return ""
    data = output.get("data", {})
    source = "".join(data.get("text/html", []))
    if source:
        if found := read_attention(source):
            tokens, heads = found
            layer = render_output.layer
            render_output.layer += 1
            head = strongest_head(heads, 1 if layer == 0 else 12)
            query = 22 if layer == 0 else 21
            return attention_widget(tokens, heads, layer, head, query, f"Layer {layer} attention, by word")
        if plot := re.search(r'"z":(\[\[.*?\]\])', source):
            return heatmap(json.loads(plot.group(1)))
        if "plotly" in source.lower():
            return ""  # The plotting library itself, not a plot.
        return source
    if "image/png" in data:
        return f'<img src="data:image/png;base64,{"".join(data["image/png"]).strip()}" alt="">'
    text = "".join(output.get("text", data.get("text/plain", [])))
    return f'<pre class="output">{html.escape(ANSI.sub("", text).strip())}</pre>' if text.strip() else ""


def render_notebook(path):
    render_output.layer = 0
    parts = []
    for cell in json.loads(path.read_text())["cells"]:
        source = "".join(cell["source"]).strip()
        if not source:
            continue
        if cell["cell_type"] == "markdown":
            parts.append(md.render(source))
            continue
        code = render_code(source)
        if source.startswith(("import ", "from ")) and source.count("\n") > 5:
            code = f"<details><summary>Imports and setup</summary>{code}</details>"
        parts.append(code + "".join(render_output(o) for o in cell.get("outputs", [])))
    return "\n".join(parts)


def render_post(path):
    body = render_notebook(path) if path.suffix == ".ipynb" else md.render(path.read_text())
    return re.sub(r"\s*<h1.*?</h1>", "", body, count=1)  # The template prints the title.


# --- Pages ------------------------------------------------------------------

def main():
    site = tomllib.loads((ROOT / "content/site.toml").read_text())
    if site.get("mixpanel_region", "us") not in ("us", "eu", "in"):
        raise SystemExit('mixpanel_region in content/site.toml must be "us", "eu" or "in"')
    if site.get("posthog_region", "us") not in ("us", "eu"):
        raise SystemExit('posthog_region in content/site.toml must be "us" or "eu"')
    posts = sorted(site["post"], key=lambda p: p["date"], reverse=True)
    for post in posts:
        path = ROOT / "content/posts" / post["file"]
        post["href"] = f"/{path.stem}.html"
        post["body"] = render_post(path)
        post["rss_date"] = format_datetime(datetime.combine(post["date"], time(), timezone.utc))

    shutil.rmtree(OUT, ignore_errors=True)
    shutil.copytree(ROOT / "static", OUT)
    env = Environment(loader=FileSystemLoader(ROOT / "templates"), trim_blocks=True, lstrip_blocks=True)
    common = {"site": site, "posts": posts}

    def write(name, template, **values):
        (OUT / name).write_text(env.get_template(template).render(**common, **values))

    write("index.html", "home.html", path="/")
    write("about.html", "about.html", path="/about.html",
          about=md.render((ROOT / "content/about.md").read_text()))
    write("writing.html", "list.html", path="/writing.html", heading="Writing", items=[
        {"href": p["href"], "name": p["title"], "note": p["date"].strftime("%b %Y"), "summary": p["summary"]}
        for p in posts
    ])
    if site["show_projects"]:
        write("projects.html", "list.html", path="/projects.html", heading="Projects", items=[
            {"href": p["url"], "name": p["name"], "note": p["language"], "summary": p["summary"]}
            for p in site["project"]
        ])
    write("404.html", "404.html", path="/404.html")
    write("feed.xml", "feed.xml")
    write("intro.html", "redirect.html")  # The old site's home page.
    for post in posts:
        write(post["href"][1:], "post.html", path=post["href"], post=post)
    (OUT / "CNAME").write_text("stemmr.xyz")
    (OUT / ".nojekyll").touch()
    print(f"Built {len(posts)} posts into {OUT.name}/")
    for key, name in (("mixpanel_token", "Mixpanel"), ("posthog_token", "PostHog")):
        if not site.get(key):  # So a missing token never goes unnoticed.
            print(f"Note: {key} in content/site.toml is empty, so the site sends nothing to {name}.")


if __name__ == "__main__":
    main()
