/**
 * 「みんなの保存」の受け口。Google スプレッドシートの「拡張機能 > Apps Script」に貼り付けて
 * ウェブアプリとして公開する（手順は README）。
 * 保存するのは、名前・日時・予想の中身（選手の番号とタイム）だけ。
 */

// 仲間内だけで使うための合言葉。必ず自分の言葉に変える（このファイルを公開リポジトリに書き戻さない）
const PASSPHRASE = "ここを変える";
const MAX_ROWS = 300;

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.pass !== PASSPHRASE) return reply({ ok: false, error: "合言葉が違います" });
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];

    if (body.action === "list") {
      const count = sheet.getLastRow();
      const rows = count ? sheet.getRange(1, 1, count, 3).getValues() : [];
      const saves = rows.reverse().map((r) => ({ name: String(r[0]), savedAt: String(r[1]), data: String(r[2]) }));
      return reply({ ok: true, saves: saves });
    }

    if (body.action === "save") {
      const name = String(body.name || "").trim().slice(0, 30);
      const data = String(body.data || "");
      if (!name || !/^[A-Za-z0-9+\-$]{1,20000}$/.test(data)) return reply({ ok: false, error: "保存できない内容です" });
      const lock = LockService.getScriptLock();
      lock.waitLock(5000);
      try {
        if (sheet.getLastRow() >= MAX_ROWS) sheet.deleteRow(1);
        // 先頭の ' で、式ではなく文字として書き込む
        sheet.appendRow(["'" + name, "'" + new Date().toISOString(), "'" + data]);
      } finally {
        lock.releaseLock();
      }
      return reply({ ok: true });
    }
    return reply({ ok: false, error: "不明な操作です" });
  } catch (error) {
    return reply({ ok: false, error: "処理できませんでした" });
  }
}

function reply(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
