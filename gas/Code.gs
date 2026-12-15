/**
 * 「みんなの予想」の保存先。Google スプレッドシートの「拡張機能 > Apps Script」に貼り付けて
 * ウェブアプリとして公開する（手順は README）。
 * 保存するのは、名前・日時・予想の中身（選手の番号とタイム）と、端末を区別する乱数だけ。
 *
 * 次の指定で、このスクリプトが触れるのを貼り付け先のスプレッドシート1つだけにする。
 * @OnlyCurrentDoc
 */

// 合言葉はない。サイトを開いた人は誰でも一覧を見て編集できる
const MAX_SAVES = 300;
const MAX_HISTORY = 3000;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const SNAPSHOT_MS = 10 * 60 * 1000;
const SAVES_SHEET = "予想"; // id, name, updatedAt, version, data, writer, deletedAt
const HISTORY_SHEET = "履歴"; // id, name, contentAt, data, takenAt

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      return reply(handle(body));
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return reply({ ok: false, error: "処理できませんでした" });
  }
}

function handle(body) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const saves = book.getSheetByName(SAVES_SHEET) || createSaves(book);
  const history = book.getSheetByName(HISTORY_SHEET) || book.insertSheet(HISTORY_SHEET);
  const now = new Date();
  const rows = read(saves, 7);
  const index = rows.findIndex((r) => r[0] === body.id);
  const row = index >= 0 ? rows[index] : null;

  if (body.action === "list") {
    return {
      ok: true,
      api: 2,
      saves: rows.filter((r) => r[0] && !r[6]).map(toSave).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
      deleted: rows.filter((r) => r[6] && now - new Date(r[6]) < KEEP_MS)
        .map((r) => ({ id: r[0], name: r[1], deletedAt: r[6] })),
    };
  }

  if (body.action === "history") {
    const snapshots = read(history, 5)
      .filter((r) => r[0] === body.id && now - new Date(r[4]) < KEEP_MS)
      .reverse()
      .map((r) => ({ name: r[1], savedAt: r[2], data: r[3] }));
    return { ok: true, snapshots: snapshots };
  }

  if (!isId(body.id)) return { ok: false, error: "保存できない内容です" };

  if (body.action === "put") {
    const name = String(body.name || "").trim().slice(0, 30);
    const data = String(body.data || "");
    if (!name || !isId(body.device) || !/^[A-Za-z0-9+\-$]{1,20000}$/.test(data)) {
      return { ok: false, error: "保存できない内容です" };
    }
    if (!row) {
      if (body.base) return { ok: false, error: "この予想は削除されています", gone: true };
      if (rows.filter((r) => !r[6]).length >= MAX_SAVES) return { ok: false, error: "保存がいっぱいです" };
      write(saves, rows.length, [body.id, name, now.toISOString(), 1, data, body.device, ""]);
      return { ok: true, version: 1, updatedAt: now.toISOString() };
    }
    if (row[6]) return { ok: false, error: "この予想は削除されています", gone: true };
    const version = Number(row[3]);
    if (row[4] === data && row[1] === name) return { ok: true, version: version, updatedAt: row[2] };
    // 版が違っても、最後に書いたのが同じ端末なら自分の保存の続きとして受け付ける
    if (version !== body.base && row[5] !== body.device) return { ok: false, conflict: toSave(row) };
    snapshot(history, row, now, body.snapshot === true || row[5] !== body.device);
    write(saves, index, [body.id, name, now.toISOString(), version + 1, data, body.device, ""]);
    purge(saves, history, now);
    return { ok: true, version: version + 1, updatedAt: now.toISOString() };
  }

  if (!row) return { ok: false, error: "見つかりません", gone: true };

  if (body.action === "remove" || body.action === "undelete") {
    const deletedAt = body.action === "remove" ? now.toISOString() : "";
    write(saves, index, [row[0], row[1], now.toISOString(), Number(row[3]) + 1, row[4], row[5], deletedAt]);
    return { ok: true };
  }
  return { ok: false, error: "不明な操作です" };
}

/** 上書きする前の内容を控える。10分に1回。別の端末が書き換えるときは必ず残す */
function snapshot(history, row, now, always) {
  const all = read(history, 5);
  let last = null;
  for (let i = all.length - 1; i >= 0 && !last; i--) if (all[i][0] === row[0]) last = all[i];
  if (last && last[3] === row[4] && last[1] === row[1]) return;
  if (!always && last && now - new Date(last[4]) < SNAPSHOT_MS) return;
  write(history, all.length, [row[0], row[1], row[2], row[4], now.toISOString()]);
}

/** 7日を過ぎた控えと、削除した予想を消す */
function purge(saves, history, now) {
  const old = read(history, 5);
  let count = Math.max(0, old.length - MAX_HISTORY);
  while (count < old.length && now - new Date(old[count][4]) >= KEEP_MS) count++;
  if (count) history.deleteRows(1, count);
  const rows = read(saves, 7);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i][6] && now - new Date(rows[i][6]) >= KEEP_MS) saves.deleteRow(i + 1);
  }
}

/** 前の版のシート（名前, 日時, 中身）があれば引き継ぐ */
function createSaves(book) {
  const before = read(book.getSheets()[0], 3).filter((r) => r[0] && r[2]);
  const saves = book.insertSheet(SAVES_SHEET);
  before.forEach((r, i) => {
    const id = Utilities.getUuid().replace(/-/g, "");
    write(saves, i, [id, String(r[0]), String(r[1]), 1, String(r[2]), "", ""]);
  });
  return saves;
}

function read(sheet, width) {
  const count = sheet.getLastRow();
  return count ? sheet.getRange(1, 1, count, width).getValues() : [];
}

function write(sheet, index, values) {
  // 先頭の ' で、式や日付ではなく文字として書き込む
  const row = values.map((v) => (typeof v === "number" ? v : "'" + v));
  sheet.getRange(index + 1, 1, 1, row.length).setValues([row]);
}

function isId(value) {
  return /^[a-z0-9]{8,40}$/.test(String(value || ""));
}

function toSave(r) {
  return { id: r[0], name: r[1], updatedAt: r[2], version: Number(r[3]), data: r[4] };
}

function reply(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
