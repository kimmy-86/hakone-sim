/** 「みんなの予想」の読み書き。相手は gas/Code.gs */

export interface RemoteDoc {
  id: string;
  name: string;
  updatedAt: string;
  version: number;
  /** scenario.encode の結果 */
  data: string;
}
export interface Deleted {
  id: string;
  name: string;
  deletedAt: string;
}
export interface Snapshot {
  name: string;
  savedAt: string;
  data: string;
}
export interface PutRequest {
  id: string;
  name: string;
  data: string;
  /** 手元の版。新しく作るときは 0 */
  base: number;
  device: string;
  /** 上書きする前の内容を必ず控える */
  snapshot: boolean;
}
export type PutResult = { version: number; updatedAt: string } | { conflict: RemoteDoc };

export interface Api {
  list(): Promise<{ saves: RemoteDoc[]; deleted: Deleted[] }>;
  put(request: PutRequest, keepalive?: boolean): Promise<PutResult>;
  remove(id: string): Promise<void>;
  undelete(id: string): Promise<void>;
  history(id: string): Promise<Snapshot[]>;
}

/** 相手に届いたうえで断られた。gone は、その予想がもう無い */
export class Refused extends Error {
  constructor(message: string, readonly gone = false) {
    super(message);
  }
}

export type Send = (body: Record<string, unknown>, keepalive: boolean) => Promise<unknown>;

export const post = (url: string): Send => async (body, keepalive) => {
  // Content-Type を付けないと text/plain になり、事前確認（preflight）なしで送れる
  const response = await fetch(url, { method: "POST", body: JSON.stringify(body), keepalive });
  if (!response.ok) throw new Error("通信に失敗しました");
  return response.json();
};

interface Reply {
  ok: boolean;
  error?: string;
  gone?: boolean;
  api?: number;
  conflict?: RemoteDoc;
  version?: number;
  updatedAt?: string;
  saves?: RemoteDoc[];
  deleted?: Deleted[];
  snapshots?: Snapshot[];
}

export function createApi(send: Send): Api {
  const call = async (body: Record<string, unknown>, keepalive = false): Promise<Reply> => {
    const reply = (await send(body, keepalive)) as Reply;
    if (!reply.ok && !reply.conflict) throw new Refused(reply.error ?? "処理できませんでした", reply.gone);
    return reply;
  };
  return {
    async list() {
      const reply = await call({ action: "list" });
      if (reply.api !== 2) throw new Refused("保存先のスクリプトが古いままです");
      return { saves: reply.saves ?? [], deleted: reply.deleted ?? [] };
    },
    async put(request, keepalive = false) {
      const reply = await call({ action: "put", ...request }, keepalive);
      return reply.conflict ? { conflict: reply.conflict } : { version: reply.version!, updatedAt: reply.updatedAt! };
    },
    async remove(id) {
      await call({ action: "remove", id });
    },
    async undelete(id) {
      await call({ action: "undelete", id });
    },
    async history(id) {
      return (await call({ action: "history", id })).snapshots ?? [];
    },
  };
}
