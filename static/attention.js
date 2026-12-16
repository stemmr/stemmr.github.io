// Makes the attention figures respond to the pointer and keyboard.
for (const figure of document.querySelectorAll("[data-attention]")) {
  const data = JSON.parse(figure.querySelector("script").textContent);
  const buttons = [...figure.querySelectorAll(".att-text button")];
  const readout = figure.querySelector(".att-readout");
  const picker = figure.querySelector(".att-heads");
  let { head, query } = data;

  const quote = (i) => (i === 0 ? data.tokens[0] : `“${data.tokens[i]}”`);

  function show(i) {
    const weights = data.heads[head][i];
    for (const button of buttons) {
      button.style.setProperty("--w", weights[button.dataset.i]);
    }
    const top = weights.indexOf(Math.max(...weights));
    const target = top === i ? "itself" : quote(top);
    readout.textContent =
      `At ${quote(i)}, head ${data.layer}.${head} puts ${Math.round(weights[top] * 100)}% of its attention on ${target}.`;
  }

  function select(i) {
    query = i;
    for (const button of buttons) {
      const on = Number(button.dataset.i) === i;
      button.setAttribute("aria-pressed", on);
      button.tabIndex = on ? 0 : -1;
    }
    show(i);
  }

  for (const button of buttons) {
    const i = Number(button.dataset.i);
    button.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && show(i));
    button.addEventListener("click", () => select(i));
    button.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      const next = step && buttons.find((b) => Number(b.dataset.i) === i + step);
      if (!next) return;
      e.preventDefault();
      select(i + step);
      next.focus();
    });
  }
  figure.querySelector(".att-text").addEventListener("pointerleave", () => show(query));

  if (picker) {
    for (const [h, matrix] of Object.entries(data.heads)) {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-pressed", Number(h) === head);
      const canvas = document.createElement("canvas");
      const n = (canvas.width = canvas.height = matrix.length);
      const image = new ImageData(n, n);
      matrix.flat().forEach((w, p) => image.data.set([0, 0, 0, Math.round(w * 255)], p * 4));
      const context = canvas.getContext("2d");
      context.putImageData(image, 0, 0);
      // Recolor with the page's highlight color, keeping the weights as opacity.
      const paint = () => {
        context.globalCompositeOperation = "source-in";
        context.fillStyle = getComputedStyle(figure).getPropertyValue("--mark");
        context.fillRect(0, 0, n, n);
      };
      paint();
      matchMedia("(prefers-color-scheme: dark)").addEventListener("change", paint);
      button.append(canvas, `${data.layer}.${h}`);
      button.addEventListener("click", () => {
        head = Number(h);
        for (const b of picker.children) b.setAttribute("aria-pressed", b === button);
        show(query);
      });
      picker.append(button);
    }
  }
  show(query);
}
