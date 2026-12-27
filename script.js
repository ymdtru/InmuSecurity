"use strict";
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rand = (min, max) => min + (Math.random() * (max - min + 1) | 0);

let categories = null;
let game = null;
let lastName = "";
let timeModeActive = false;

function showScreen(id) {
  for (const screen of ["title-screen", "time-setup", "ranking-screen", "time-game", "time-result", "gate", "done"])
    $(screen).hidden = screen !== id;
}
function returnToTitle() {
  close();
  timeModeActive = false;
  showScreen("title-screen");
}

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
  $("reload").hidden = false;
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
  if (!g || el.classList.contains("gone")) return;
  $("error").textContent = "";
  if (timeModeActive) {
    el.setAttribute("aria-pressed", el.classList.toggle("selected"));
    const id = el.data.id;
    if (el.classList.contains("selected")) timeState.selected.add(id);
    else timeState.selected.delete(id);
    $("verify").disabled = false;
    $("verify").textContent = "確認";
    return;
  }
  if (!g.dynamic) {
    el.setAttribute("aria-pressed", el.classList.toggle("selected"));
    return updateButton();
  }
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
  if (!game || timeModeActive) return;
  const touched = $("grid").querySelector(".selected");
  $("verify").textContent = game.dynamic || touched ? "確認" : "スキップ";
  $("verify").disabled = game.pending > 0;
}
function verify() {
  if (timeModeActive) return submitTimeAnswer();
  if (!game) return;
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
  showScreen("done");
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
    check.className = "check";
  }
}
function close() {
  game = null;
  $("layer").hidden = true;
  $("check").className = "check";
  $("reload").hidden = false;
}
function place() {
  if ($("layer").hidden) return;
  const p = $("popup");
  p.removeAttribute("style");
  p.className = "";
  // Time attack has no anchor; always center the popup
  if (timeModeActive || $("gate").hidden) {
    $("layer").classList.add("center");
    p.className = "center";
    const h = p.offsetHeight;
    p.style.setProperty("--s", Math.min(1, (innerWidth - 8) / 400, (innerHeight - 8) / h));
    return;
  }
  const r = $("anchor").getBoundingClientRect();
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

// Time attack API integration
const API_ORIGIN = "https://honobono-shrine.ykdm44.com";
const API_BASE = API_ORIGIN + "/InmuSecurity/api";
let timeState = { sessionId: "", challengeId: "", question: 1, total: 10, tiles: [], selected: new Set(), busy: false };

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  const response = await fetch(API_BASE + path, {
    ...options,
    headers,
    cache: "no-store"
  });
  let data;
  try { data = await response.json(); }
  catch { throw new Error("サーバーから正しい応答を受け取れませんでした。"); }
  if (!response.ok) throw new Error(data.error || `通信エラー (${response.status})`);
  return data;
}
function formatTime(ms) {
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor(ms / 1000) % 60;
  const millis = ms % 1000;
  return `${String(minutes).padStart(2,"0")}:${String(seconds).padStart(2,"0")}.${String(millis).padStart(3,"0")}`;
}
async function renderTimeQuestion(data, message = "") {
  timeState.challengeId = data.challenge_id;
  timeState.question = data.question;
  timeState.total = data.total || 10;
  timeState.tiles = data.tiles || [];
  timeState.selected = new Set();
  timeState.busy = false;
  $("time-progress").textContent = `第${timeState.question}問 / 全${timeState.total}問`;
  $("time-feedback").textContent = message;
  $("error").textContent = message;

  const picks = timeState.tiles.map(tile => ({
    url: new URL(tile.image_url, API_ORIGIN).href,
    correct: false,
    id: tile.id
  }));
  await Promise.all(picks.map(p => preload(p.url)));

  game = { dynamic: false, pending: 0 };
  $("target").textContent = data.target;
  $("hint").textContent = "該当するものをすべて選んでから[確認]をクリックします。";
  $("grid").replaceChildren(...picks.map((p, i) => {
    const el = makeTile(p, i);
    el.data = p;
    return el;
  }));
  $("grid").classList.remove("busy");
  $("reload").hidden = true;
  $("reload").disabled = true;
  $("verify").textContent = "確認";
  $("verify").disabled = false;
  $("layer").hidden = false;
  place();
}
async function startTimeAttack() {
  $("time-start").disabled = true;
  $("time-setup-error").textContent = "サーバーに接続しています…";
  try {
    const identity = await api("/identity", { method: "POST", body: "{}" });
    const started = await api("/start", {
      method: "POST",
      body: JSON.stringify({ player_id: identity.player_id, nickname: $("nickname").value })
    });
    timeState.sessionId = started.session_id;
    timeModeActive = true;
    showScreen("time-game");
    await renderTimeQuestion(started);
  } catch (error) {
    console.error(error);
    $("time-setup-error").textContent = "開始できませんでした: " + error.message;
  } finally {
    $("time-start").disabled = false;
  }
}
async function submitTimeAnswer() {
  if (timeState.busy) return;
  timeState.busy = true;
  $("verify").disabled = true;
  $("verify").textContent = "判定中…";
  $("grid").classList.add("busy");
  try {
    const result = await api("/answer", {
      method: "POST",
      body: JSON.stringify({
        session_id: timeState.sessionId,
        challenge_id: timeState.challengeId,
        selected: [...timeState.selected]
      })
    });
    if (result.result === "retry") {
      await renderTimeQuestion(result, "不正解です。3秒加算されました。同じ問題に再挑戦してください。");
    } else if (result.result === "next") {
      await renderTimeQuestion(result);
    } else if (result.result === "finished") {
      close();
      timeModeActive = false;
      $("result-time").textContent = formatTime(result.time_ms);
      $("result-penalty").textContent = `ミスによる加算時間：${formatTime(result.penalty_ms)}`;
      $("result-rank-status").textContent = "ランキングに記録を送信しました。";
      showScreen("time-result");
    } else {
      throw new Error("予期しない回答結果です。");
    }
  } catch (error) {
    console.error(error);
    timeState.busy = false;
    $("error").textContent = "回答を送信できませんでした: " + error.message;
    $("time-feedback").textContent = "回答を送信できませんでした: " + error.message;
    $("verify").disabled = false;
    $("verify").textContent = "確認";
    $("grid").classList.remove("busy");
  }
}
async function loadRanking() {
  $("ranking-error").textContent = "";
  $("ranking-list").replaceChildren(Object.assign(document.createElement("p"), { className: "empty-ranking", textContent: "読み込み中…" }));
  try {
    const data = await api("/ranking", { headers: {} });
    const rows = data.ranking || [];
    if (!rows.length) {
      $("ranking-list").replaceChildren(Object.assign(document.createElement("p"), { className: "empty-ranking", textContent: "まだ記録がありません。" }));
      return;
    }
    $("ranking-list").replaceChildren(...rows.map(row => {
      const item = document.createElement("div");
      item.className = "ranking-row";
      const rank = document.createElement("span"); rank.className = "ranking-rank"; rank.textContent = row.rank;
      const name = document.createElement("span"); name.className = "ranking-name"; name.textContent = row.nickname;
      const time = document.createElement("span"); time.className = "ranking-time"; time.textContent = formatTime(row.time_ms);
      item.append(rank, name, time);
      return item;
    }));
  } catch (error) {
    console.error(error);
    $("ranking-list").replaceChildren(Object.assign(document.createElement("p"), { className: "empty-ranking", textContent: "読み込みに失敗しました。" }));
    $("ranking-error").textContent = "ランキングを取得できませんでした: " + error.message;
  }
}

$("time-start").onclick = startTimeAttack;
$("time-quit").onclick = () => { close(); timeModeActive = false; returnToTitle(); };
$("ranking-mode").addEventListener("click", () => { showScreen("ranking-screen"); loadRanking(); });
$("ranking-refresh").onclick = loadRanking;
$("result-ranking").onclick = () => { showScreen("ranking-screen"); loadRanking(); };
$("result-title").onclick = returnToTitle;
$("normal-mode").onclick = () => showScreen("gate");
$("time-mode").onclick = () => showScreen("time-setup");
$("time-back").onclick = $("ranking-back").onclick = returnToTitle;
$("return-title").onclick = $("done-title").onclick = returnToTitle;
$("check").onclick = open;
$("verify").onclick = verify;
$("reload").onclick = () => newChallenge();
$("backdrop").onclick = () => {
  if (timeModeActive) return; // タイムアタック中は背景クリックで閉じない
  close();
};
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
    else if (!$("layer").hidden && !timeModeActive) close();
  }
});
for (const type of ["contextmenu", "dragstart"])
  $("grid").addEventListener(type, e => e.preventDefault());
