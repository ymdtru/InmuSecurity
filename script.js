"use strict";
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rand = (min, max) => min + (Math.random() * (max - min + 1) | 0);

let categories = null;
let game = null;   // 現在の問題
let lastName = "";

async function load() {
  const res = await fetch(new URL("images.json", base()), { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = await res.json();
  const list = data.categories
    .filter(c => c.images.length)
    .map(c => ({
      name: c.name || c.folder,
      urls: c.images.map(f => new URL(`${encodeURIComponent(c.folder)}/${encodeURIComponent(f)}`, base()).href)
    }));
  if (list.length < 2) throw new Error("題材フォルダが2つ以上必要です");
  return list;
}
const base = () => new URL(CONFIG.base, location.href);

// 読み込めない画像があってもタイルは表示する
const preload = url => new Promise(done => {
  const img = new Image();
  img.onload = img.onerror = done;
  img.src = url;
});

async function newChallenge(message = "") {
  const token = {};
  game = token;
  $("grid").classList.add("busy");
  $("verify").disabled = $("reload").disabled = true;

  const target = shuffle(categories.filter(c => c.name !== lastName))[0] || categories[0];
  lastName = target.name;
  const good = shuffle([...target.urls]);
  const bad = shuffle(categories.filter(c => c !== target).flatMap(c => c.urls));
  const count = Math.min(good.length, Math.max(rand(2, 4), 9 - bad.length));
  const picks = good.splice(0, count).map(url => ({ url, correct: true }));
  for (let i = 0; picks.length < 9; i++) picks.push({ url: bad[i % bad.length], correct: false });
  const spare = bad.slice(9 - count);
  shuffle(picks);
  await Promise.all(picks.map(p => preload(p.url)));
  if (game !== token) return;

  Object.assign(token, { dynamic: Math.random() < 0.5, good, spare, extra: rand(0, 2), pending: 0 });
  $("target").textContent = target.name;
  $("hint").textContent = token.dynamic
    ? "該当する画像がなくなったら[確認]をクリックします。"
    : "該当するものをすべて選んでから[確認]をクリックします。";
  $("error").textContent = message;
  $("grid").replaceChildren(...picks.map(makeTile));
  $("grid").classList.remove("busy");
  $("reload").disabled = false;
  updateButton();
  place();
}

function makeTile(data, i) {
  const el = document.createElement("button");
  el.className = "tile";
  el.setAttribute("aria-label", `画像${i + 1}`);
  el.setAttribute("aria-pressed", "false");
  el.append(document.createElement("b"));
  setImage(el, data);
  el.onclick = () => clickTile(el);
  return el;
}
function setImage(el, { url, correct }) {
  el.data = { url, correct };
  el.firstChild.style.backgroundImage = `url("${url}")`;
}

async function clickTile(el) {
  const g = game;
  if (el.classList.contains("gone")) return;
  $("error").textContent = "";
  if (!g.dynamic) {
    el.setAttribute("aria-pressed", el.classList.toggle("selected"));
    return updateButton();
  }
  // 動的モード: 押したタイルは正誤に関係なく入れ替わる。ハズレは記録して確認時に判定
  if (!el.data.correct) g.mistake = true;
  el.classList.add("gone");
  g.pending++;
  updateButton();
  let next;
  if (g.extra > 0 && g.good.length) { g.extra--; next = { url: g.good.pop(), correct: true }; }
  else next = { url: g.spare.pop() || pickUnused(), correct: false };
  await Promise.all([preload(next.url), sleep(rand(900, 1600))]);
  if (game !== g) return;
  setImage(el, next);
  el.classList.remove("gone");
  g.pending--;
  updateButton();
}
function pickUnused() {
  const others = categories.filter(c => c.name !== lastName).flatMap(c => c.urls);
  const shown = [...$("grid").children].map(t => t.data.url);
  const unused = others.filter(u => !shown.includes(u));
  return shuffle(unused.length ? unused : others)[0];
}

function updateButton() {
  const touched = $("grid").querySelector(".selected");
  $("verify").textContent = game.dynamic || touched ? "確認" : "スキップ";
  $("verify").disabled = game.pending > 0;
}

function verify() {
  const tiles = [...$("grid").children];
  const selected = t => t.classList.contains("selected");
  const wrong = game.mistake || tiles.some(t => selected(t) && !t.data.correct);
  const missed = tiles.some(t => t.data.correct && !selected(t));
  if (wrong) return newChallenge("もう一度お試しください。");
  if (missed) {
    $("error").textContent = game.dynamic ? "新しい画像も確認してください。" : "該当する画像をすべて選択してください。";
    return;
  }
  succeed();
}

async function succeed() {
  close();
  const check = $("check");
  check.className = "check loading";
  await sleep(700);
  check.className = "check ok";
  check.setAttribute("aria-checked", "true");
  await sleep(1100);
  $("gate").hidden = true;
  $("done").hidden = false;
}

async function open() {
  const check = $("check");
  if (check.className !== "check") return;
  check.className = "check loading";
  $("status").textContent = "";
  try {
    const [list] = await Promise.all([load(), sleep(rand(600, 1200))]);
    categories = list;
    await newChallenge();
    $("layer").hidden = false;
    place();
  } catch (e) {
    console.error(e);
    close();
    $("status").textContent = "読み込めませんでした。もう一度チェックしてください。";
  }
}

function close() {
  game = null;
  $("layer").hidden = true;
  $("check").className = "check";
}

// PCはチェックボックスの右横、狭い画面は中央に表示(はみ出す場合は縮小)
function place() {
  if ($("layer").hidden) return;
  const p = $("popup"), r = $("anchor").getBoundingClientRect();
  p.removeAttribute("style");
  p.className = "";
  const h = p.offsetHeight, roomy = innerWidth - r.right > 420 && innerHeight > h + 16;
  $("layer").classList.toggle("center", !roomy);
  if (roomy) {
    p.style.left = r.right + 10 + "px";
    p.style.top = Math.max(8, Math.min(r.top + r.height / 2 - h / 2, innerHeight - h - 8)) + "px";
  } else {
    p.className = "center";
    p.style.setProperty("--s", Math.min(1, (innerWidth - 8) / 400, (innerHeight - 8) / h));
  }
}

$("check").onclick = open;
$("verify").onclick = verify;
$("reload").onclick = () => newChallenge();
$("backdrop").onclick = close;
$("again").onclick = () => {
  $("done").hidden = true;
  $("gate").hidden = false;
  $("check").className = "check";
  $("check").setAttribute("aria-checked", "false");
};
$("notice-ok").onclick = () => { $("notice").hidden = true; };
addEventListener("resize", place);
addEventListener("keydown", e => {
  if (e.key === "Escape") {
    if (!$("notice").hidden) $("notice").hidden = true;
    else if (!$("layer").hidden) close();
  }
});
for (const type of ["contextmenu", "dragstart"])
  $("grid").addEventListener(type, e => e.preventDefault());
