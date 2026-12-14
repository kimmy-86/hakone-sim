/** 「みんなの保存」の読み書き。相手は gas/Code.gs */
import { isSaved, type Saved } from "./saves";

type Reply = { ok: true; saves?: unknown[] } | { ok: false; error: string };

async function call(url: string, body: Record<string, string>): Promise<Reply> {
  // Content-Type を付けないと text/plain になり、事前確認（preflight）なしで送れる
  const response = await fetch(url, { method: "POST", body: JSON.stringify(body) });
  if (!response.ok) throw new Error("通信に失敗しました");
  const reply = (await response.json()) as Reply;
  if (!reply.ok) throw new Error(reply.error);
  return reply;
}

export async function listShared(url: string, pass: string): Promise<Saved[]> {
  const reply = await call(url, { action: "list", pass });
  return reply.ok ? (reply.saves ?? []).filter(isSaved) : [];
}

export async function postShared(url: string, pass: string, name: string, data: string): Promise<void> {
  await call(url, { action: "save", pass, name, data });
}
