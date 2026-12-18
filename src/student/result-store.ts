import { randomBytes } from "node:crypto";
import { tokenFingerprint } from "../profile/student-profile.js";
import { TtlMemoryStore } from "../stores/session-store.js";
import type { Assessment } from "../types.js";

export interface Results {
  handle: string;
  session: string;
  chatId: number;
  semesters: Map<number, Assessment[]>;
}

export class ResultStore extends TtlMemoryStore<Results> {
  constructor() { super(300_000); }

  save(userId: string, chatId: number, token: string, rows: Assessment[]): Results {
    const semesters = new Map<number, Assessment[]>();
    for (const row of rows) {
      const group = semesters.get(row.semesterId);
      if (group) group.push(row);
      else semesters.set(row.semesterId, [row]);
    }
    const results = {
      handle: randomBytes(12).toString("base64url"),
      session: tokenFingerprint(token), chatId, semesters,
    };
    this.set(userId, results);
    return results;
  }

  resolve(userId: string, chatId: number, token: string, handle: string): Results | undefined {
    const results = this.get(userId);
    if (!results) return;
    if (results.session !== tokenFingerprint(token)) {
      this.delete(userId);
      return;
    }
    if (results.chatId === chatId && results.handle === handle) return results;
  }
}
