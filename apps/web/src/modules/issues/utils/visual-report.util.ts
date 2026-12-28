// Read the frontend-acceptance export as inert data. Never mount nodes from it.
function directText(node: Element) {
  return Array.from(node.childNodes)
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent?.trim())
    .filter(Boolean)
    .join(" ");
}
function entry(link: string | null | undefined) {
  if (!link || !URL.canParse(link)) return;
  const url = new URL(link);
  if (url.username || url.password) return;
  if (
    url.protocol === "https:" ||
    (url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  )
    return url.href;
}
function media(node: Element, kind: "img" | "video") {
  const source = node.querySelector(kind)?.getAttribute("src");
  if (!source) return;
  const pattern =
    kind === "img"
      ? /^data:image\/(png|jpeg|webp);base64,/
      : /^data:video\/(webm|mp4);base64,/;
  if (!pattern.test(source)) throw Error("Unsupported report media");
  return source;
}
export function parseVisualReport(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  const title = root.querySelector("h1")?.textContent;
  const cards = Array.from(root.querySelectorAll("article"), (card) => {
    const header = card.querySelector("h2");
    const status = header?.querySelector("small")?.textContent;
    const sections = Array.from(
      card.querySelectorAll("section > div"),
      (block) => ({
        label: block.querySelector("b")?.textContent,
        description: directText(block),
        image: media(block, "img"),
      }),
    );
    if (!header || !status || sections.length < 2)
      throw Error("Incomplete report");
    return {
      name: directText(header),
      status,
      sections,
      tags: Array.from(card.classList),
      review: card.querySelector("aside")?.textContent,
      url: entry(card.querySelector("a")?.getAttribute("href")),
      steps: directText(card),
      expected: card.querySelector("p")?.textContent,
      video: media(card, "video"),
      summary: card.querySelector("summary")?.textContent,
      history: Array.from(
        card.querySelectorAll("details li"),
        (li) => li.textContent,
      ),
    };
  });
  if (!title || !cards.length) throw Error("Unsupported report");
  return {
    title,
    context: root.querySelector("h1 + p")?.textContent,
    summary: root.querySelector("p.summary")?.textContent,
    cards,
  };
}
