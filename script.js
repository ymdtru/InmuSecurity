"use strict";
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rand = (min, max) => min + (Math.random() * (max - min + 1) | 0);

let categories = null;
let game = null;
let lastName = "";
let timeModeActive = false;
let timeAttackPending = false;

function showScreen(id) {
  for (const screen of ["title-screen", "time-setup", "ranking-screen", "time-game", "time-result", "gate", "done"])
    $(screen).hidden = screen !== id;

  // メニュー系画面だけに切り替え演出を適用し、ゲーム画面には影響させない。
  if (["title-screen", "time-setup", "ranking-screen", "time-result"].includes(id)) {
    const target = $(id);
    target.classList.remove("screen-enter");
    void target.offsetWidth;
    target.classList.add("screen-enter");
  }
}
function returnToTitle() {
  close();
  timeModeActive = false;
  timeAttackPending = false;
  timeState.running = false;
  timeState.prefetch = null;
  resetGate();
  showScreen("title-screen");
}
function resetGate() {
  const check = $("check");
  check.className = "check";
  check.setAttribute("aria-checked", "false");
  $("status").textContent = "";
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
function warmImages(urls) {
  for (const url of urls) {
    const img = new Image();
    img.src = url;
  }
}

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

  if (timeAttackPending) {
    return beginTimeAttackFromGate();
  }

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

async function beginTimeAttackFromGate() {
  const check = $("check");
  const overlay = $("countdown-overlay");
  const countdownText = $("countdown-text");
  check.className = "check loading";
  $("status").textContent = "";
  overlay.hidden = false;

  const showCountdown = async text => {
    countdownText.textContent = text;
    countdownText.classList.remove("pop");
    void countdownText.offsetWidth;
    countdownText.classList.add("pop");
    await sleep(850);
  };

  try {
    // 問題データと最初の問題画像を先に読み込み、準備完了後にカウントダウンする。
    if (!categories) categories = await load();
    const firstChallenge = buildChallenge("");
    await Promise.all(firstChallenge.picks.map(p => preload(p.url)));

    for (let n = 3; n >= 1; n--) await showCountdown(String(n));
    await showCountdown("START!");

    timeAttackPending = false;
    timeState.running = true;
    timeState.question = 1;
    timeState.total = TOTAL_QUESTIONS;
    timeState.penaltyMs = 0;
    timeState.startTime = 0;
    timeState.timerStarted = false;
    timeState.lastName = "";
    timeState.busy = false;
    timeState.prefetch = null;
    timeModeActive = true;

    overlay.hidden = true;
    check.className = "check";
    showScreen("time-game");
    showTimeChallenge(firstChallenge);
  } catch (e) {
    console.error(e);
    timeAttackPending = false;
    timeModeActive = false;
    timeState.running = false;
    overlay.hidden = true;
    check.className = "check";
    $("status").textContent = "開始できませんでした: " + e.message;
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

const API_ORIGIN = "https://honobono-shrine.ykdm44.com";
const API_BASE = API_ORIGIN + "/InmuSecurity/api";
const TOTAL_QUESTIONS = 10;
const PENALTY_MS = 3000;
const PLAYER_ID_KEY = "inmu_player_id";

function getPlayerId() {
  let id = localStorage.getItem(PLAYER_ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(PLAYER_ID_KEY, id);
  }
  return id;
}
function getNickname() {
  const raw = ($("nickname").value || "").trim();
  return raw || "名無し先輩";
}

let timeState = {
  running: false,
  question: 1,
  total: TOTAL_QUESTIONS,
  penaltyMs: 0,
  startTime: 0,
  timerStarted: false,
  lastName: "",
  currentPicks: null,
  busy: false,
  prefetch: null
};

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
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

function buildChallenge(avoidName) {
  const target = shuffle(categories.filter(c => c.name !== avoidName))[0] || categories[0];
  const good = shuffle([...target.urls]);
  const bad = shuffle(categories.filter(c => c !== target).flatMap(c => c.urls));
  const count = Math.min(good.length, Math.max(rand(2, 4), 9 - bad.length));
  const picks = good.splice(0, count).map(url => ({ url, correct: true }));
  for (let i = 0; picks.length < 9; i++) picks.push({ url: bad[i % bad.length], correct: false });
  shuffle(picks);
  return { name: target.name, picks };
}

function schedulePrefetch() {
  if (!timeState.running || timeState.question >= timeState.total) {
    timeState.prefetch = null;
    return;
  }
  const next = buildChallenge(timeState.lastName);
  timeState.prefetch = next;
  warmImages(next.picks.map(p => p.url));
}

function showTimeChallenge(challenge, message = "") {
  timeState.busy = false;
  timeState.currentPicks = challenge.picks;
  timeState.lastName = challenge.name;

  $("time-progress").textContent = `第${timeState.question}問 / 全${timeState.total}問`;
  $("time-feedback").textContent = message;
  $("error").textContent = message;

  game = { dynamic: false, pending: 0 };
  $("target").textContent = challenge.name;
  $("hint").textContent = "該当するものをすべて選んでから[確認]をクリックします。";
  $("reload").hidden = true;
  $("reload").disabled = true;
  $("grid").replaceChildren(...challenge.picks.map((p, i) => makeTile(p, i)));
  $("grid").classList.remove("busy");
  $("verify").textContent = "確認";
  $("verify").disabled = false;
  $("layer").hidden = false;
  place();

  if (!timeState.timerStarted) {
    timeState.startTime = performance.now();
    timeState.timerStarted = true;
  }

  schedulePrefetch();
}

function startTimeAttack() {
  $("time-setup-error").textContent = "";
  timeAttackPending = true;
  timeModeActive = false;
  resetGate();
  showScreen("gate");
}

function submitTimeAnswer() {
  if (!timeModeActive || timeState.busy || !timeState.currentPicks) return;
  timeState.busy = true;
  $("verify").disabled = true;
  $("verify").textContent = "判定中…";
  $("grid").classList.add("busy");

  const tiles = [...$("grid").children];
  const selected = t => t.classList.contains("selected");
  const wrong = tiles.some(t => selected(t) && !t.data.correct);
  const missed = tiles.some(t => t.data.correct && !selected(t));

  if (wrong || missed) {
    timeState.penaltyMs += PENALTY_MS;
    const msg = wrong
      ? "不正解です。3秒加算されました。同じ問題に再挑戦してください。"
      : "該当する画像をすべて選択してください。";
    const retry = {
      name: timeState.lastName,
      picks: timeState.currentPicks.map(p => ({ url: p.url, correct: p.correct }))
    };
    showTimeChallenge(retry, msg);
    return;
  }

  if (timeState.question >= timeState.total) {
    finishTimeAttack();
    return;
  }
  timeState.question++;
  let next = timeState.prefetch;
  timeState.prefetch = null;
  if (!next || next.name === timeState.lastName) {
    next = buildChallenge(timeState.lastName);
  }
  showTimeChallenge(next);
}

async function finishTimeAttack() {
  const elapsed = timeState.timerStarted
    ? Math.round(performance.now() - timeState.startTime)
    : 0;
  const totalMs = elapsed + timeState.penaltyMs;
  close();
  timeModeActive = false;
  timeState.running = false;
  timeState.prefetch = null;

  $("result-time").textContent = formatTime(totalMs);
  $("result-penalty").textContent = `ミスによる加算時間：${formatTime(timeState.penaltyMs)}`;
  $("result-rank-status").textContent = "ランキングに記録を送信しています…";
  showScreen("time-result");

  try {
    const data = await api("/ranking", {
      method: "POST",
      body: JSON.stringify({
        player_id: getPlayerId(),
        nickname: getNickname(),
        time_ms: totalMs
      })
    });
    if (data.rank != null) {
      $("result-rank-status").textContent = `ランキングに記録しました（${data.rank}位）。`;
    } else {
      $("result-rank-status").textContent = "ランキングに記録を送信しました。";
    }
  } catch (error) {
    console.error(error);
    $("result-rank-status").textContent = "ランキングへの登録に失敗しました: " + error.message;
  }
}

async function loadRanking() {
  $("ranking-error").textContent = "";
  $("ranking-list").replaceChildren(Object.assign(document.createElement("p"), { className: "empty-ranking", textContent: "読み込み中…" }));
  try {
    const data = await api("/ranking", { method: "GET" });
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
$("time-quit").onclick = () => {
  close();
  timeModeActive = false;
  timeAttackPending = false;
  timeState.running = false;
  timeState.prefetch = null;
  returnToTitle();
};
$("ranking-mode").addEventListener("click", () => { showScreen("ranking-screen"); loadRanking(); });
$("ranking-refresh").onclick = loadRanking;
$("result-ranking").onclick = () => { showScreen("ranking-screen"); loadRanking(); };
$("result-title").onclick = returnToTitle;
$("normal-mode").onclick = () => {
  timeAttackPending = false;
  resetGate();
  showScreen("gate");
};
$("time-mode").onclick = () => showScreen("time-setup");
$("time-back").onclick = $("ranking-back").onclick = returnToTitle;
$("return-title").onclick = () => {
  timeAttackPending = false;
  returnToTitle();
};
$("done-title").onclick = returnToTitle;
$("check").onclick = open;
$("verify").onclick = verify;
$("reload").onclick = () => newChallenge();
$("backdrop").onclick = () => {
  if (timeModeActive) return;
  close();
};
$("again").onclick = () => {
  $("done").hidden = true;
  $("gate").hidden = false;
  resetGate();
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
