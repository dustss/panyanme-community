"use strict";
const el = id => document.getElementById(id);
const demoURL = "https://dustss.github.io/panyanme-community/";
const tips = {
  rose: "看正中间挨在一起的两颗粉点。试着取消第 4 颗，第 5 颗会保留。",
  mint: "第 4 颗是黑色三角体上的小绿点。放大原图，更容易找到这样的脚点。",
  ink: "黑点在深色背景上容易看漏。选黑线时，程序会在选区外侧加一圈白边。",
  heart: "和黑线用的是同一张照片。换一组岩点，就能分享另一条线。"
};
let key, holds, selected, source, output, timer, revision = 0, shareTimer;
function stop() {
  clearInterval(timer);
  timer = null;
  el("play").textContent = "▶ 逐点回放";
}
async function draw() {
  const id = ++revision;
  const masks = holds.filter((_, i) => selected.has(i)).map(h => h.mask);
  const isFull = masks.length === holds.length;
  el("count").textContent = masks.length + " / " + holds.length + " 点";
  el("clear").disabled = !masks.length;
  el("all").disabled = isFull;
  el("download").disabled = true;
  el("markers").querySelectorAll("button").forEach((b,i) => {
    b.setAttribute("aria-pressed", String(selected.has(i)));
    b.firstChild.textContent = selected.has(i) ? i + 1 : "+";
  });
  try {
    const url = masks.length
      ? await ClimbHolds.compositeDecodedMaskToObjectUrl(source, ClimbHolds.unionMasks(masks), undefined,
           {holdsColor: key === "ink" ? "black" : null})
      : await ClimbHolds.wallImageToGrayPreviewObjectUrl(source);
    if (!url) throw Error("Image unavailable");
    if (revision !== id) return URL.revokeObjectURL(url);
    const previous = output;
    output = url;
    el("after").src = url;
    if (previous) URL.revokeObjectURL(previous);
    el("download").disabled = !masks.length;
    el("result").dataset.frame = String(id);
  } catch (err) {
    if (id === revision) el("hint").textContent =
      "图片未能载入。请从 GitHub Pages 打开，或在 docs 目录启动本地静态服务器。";
    console.error(err);
  }
}
function toggle(i) {
  stop();
  if (selected.has(i)) selected.delete(i);
  else selected.add(i);
  draw();
}
function loadRoute(name, bits) {
  stop();
  key = name;
  const route = window.ROUTES[key];
  source = window.WALLS?.[route.image] || "assets/" + route.image;
  el("before").src = source;
  el("hint").textContent = tips[key];
  document.querySelectorAll("[data-key]").forEach(b =>
    b.setAttribute("aria-pressed", String(b.dataset.key === key)));
  holds = route.holds.map(h => ({...h, mask: ClimbHolds.decodeRocksamRle(h.rle)}));
  selected = new Set(holds.keys());
  if (bits?.length === holds.length && /^[01]+$/.test(bits)) {
    selected = new Set([...selected].filter(i => bits[i] === "1"));
  }
  el("markers").replaceChildren(...holds.map(({x,y,rle},i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "point";
    b.setAttribute("aria-label","第 " + (i+1) + " 颗岩点");
    b.style.left = 100*x/rle.width + "%";
    b.style.top = 100*y/rle.height + "%";
    b.append(document.createElement("span"));
    b.onclick = () => toggle(i);
    return b;
  }));
  draw();
}
el("markers").onclick = event => {
  if (event.target !== el("markers")) return;
  const rect = event.currentTarget.getBoundingClientRect();
  const i = holds.findIndex(({mask}) => ClimbHolds.maskContainsPoint(mask,
    Math.floor((event.clientX-rect.left)*mask.width/rect.width),
    Math.floor((event.clientY-rect.top)*mask.height/rect.height)));
  if (i !== -1) toggle(i);
};
el("all").onclick = () => { stop(); selected = new Set(holds.keys()); draw(); };
el("clear").onclick = () => { stop(); selected.clear(); draw(); };
el("play").onclick = () => {
  if (timer) { stop(); return; }
  selected.clear();
  draw();
  el("play").textContent = "Ⅱ 暂停回放";
  timer = setInterval(() => {
    selected.add(selected.size);
    if (selected.size === holds.length) stop();
    draw();
  }, 620);
};
el("download").onclick = () => {
  if (!output || !selected.size) return;
  const a = document.createElement("a");
  a.download = "panyanme-" + key + ".png";
  a.href = output;
  a.click();
};
el("share").onclick = async () => {
  const bits = holds.map((_, i) => selected.has(i) ? "1" : "0").join("");
  const url = demoURL + "#" + key + (selected.size === holds.length ? "" : "-" + bits);
  try {
    await navigator.clipboard.writeText(url);
    el("share").textContent = "已复制链接 ✓";
    clearTimeout(shareTimer);
    shareTimer = setTimeout(() => el("share").textContent = "复制当前选点链接", 2200);
  } catch {
    window.prompt("复制当前选点链接", url);
  }
};
document.querySelectorAll("[data-key]").forEach(b => b.onclick = () => {
  const name = b.dataset.key;
  if (name === key) loadRoute(name);
  else location.hash = name;
});
function fromHash() {
  const [name, bits] = location.hash.slice(1).split("-");
  loadRoute(Object.prototype.hasOwnProperty.call(window.ROUTES, name) ? name : "rose", bits);
}
window.addEventListener("hashchange",fromHash);
fromHash();
