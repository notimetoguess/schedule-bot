import { WebDkError, type WebDkClient } from "../integrations/webdk.js";
import { AuthLoginCoordinator } from "./auth-login-coordinator.js";
import type { AuthStore } from "./auth-store.js";
import type { CredentialCrypto } from "./credential-crypto.js";

export class AuthenticatedReads {
  private readonly coordinator = new AuthLoginCoordinator();

  constructor(
    private readonly store: AuthStore,
    private readonly client: WebDkClient,
    private readonly crypto?: CredentialCrypto,
    private readonly invalidate?: (userId: string) => void,
  ) {}

  run<Result>(userId: string, read: (token: string) => Promise<Result>): Promise<Result> {
    return this.coordinator.run(userId, async () => {
      const current = await this.store.get(userId);
      if (!current) throw new WebDkError("unauthorized", "No active session");
      let token = current.accessToken;
      try {
        try {
          return await read(token);
        } catch (error) {
          if (!(error instanceof WebDkError) || error.kind !== "unauthorized") throw error;
          this.invalidate?.(userId);
          if (!current.rememberedCredentials || !this.crypto) throw error;
          let credentials;
          try { credentials = this.crypto.decrypt(userId, current.rememberedCredentials); }
          catch { throw error; }
          const replacement = await this.client.login(credentials.email, credentials.password);
          if (!await this.store.renew(userId, token, replacement.accessToken)) {
            throw new WebDkError("unauthorized", "Session changed during renewal");
          }
          token = replacement.accessToken;
          return await read(token);
        }
      } catch (error) {
        if (error instanceof WebDkError && (error.kind === "unauthorized" || error.kind === "credentials")) {
          await this.store.delete(userId, token);
          throw new WebDkError("unauthorized", "Session rejected");
        }
        throw error;
      }
    });
  }
}
