import { LockKeyhole } from "lucide-react";
import { useState } from "react";
import type { VaultController } from "../../session/use-vault-session";
import { VaultKeyChange } from "./key-change";

export function VaultEntry({ app }: { app: VaultController }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saved, setSaved] = useState(false);
  const [suffix, setSuffix] = useState("");
  const { view } = app;
  if (view.kind === "open") return null;
  const setup = view.kind === "absent";
  return (
    <section className="vault-entry" aria-labelledby="vault-entry-title">
      <LockKeyhole size={28} aria-hidden="true" />
      <h1 id="vault-entry-title">
        {view.kind === "checking"
          ? "正在读取密码库…"
          : view.kind === "unavailable"
            ? "暂时无法读取密码库"
            : view.kind === "recovery"
              ? "保存恢复密钥"
              : setup
                ? "创建密码库"
                : "密码库已锁定"}
      </h1>
      {view.kind === "checking" || view.kind === "unavailable" ? (
        <>
          <p>账户已登录。请保持连接，密码库中的内容只在解锁后显示。</p>
          {view.kind === "unavailable" && (
            <button
              className="button primary"
              type="button"
              disabled={app.busy}
              onClick={() => void app.perform({ kind: "inspect" })}
            >
              重新读取密码库
            </button>
          )}
        </>
      ) : view.kind === "recovery" ? (
        <>
          <p>
            主密码忘记后，需要这份密钥恢复密码库。请将它保存在其他安全的地方。
          </p>
          <p>主密码和恢复密钥全部遗失后，管理员也无法找回内容。</p>
          <label className="field">
            恢复密钥
            <input
              className="recovery-key"
              aria-label="恢复密钥"
              value={view.recoveryKey}
              readOnly
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {view.write === "unknown" ? (
            <p>
              密码库创建结果尚未确认。恢复密钥仍需妥善保管，请使用上方的结果核对操作。
            </p>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (saved && suffix === view.recoveryKey.slice(-8))
                  void app.perform(
                    { kind: "confirm-setup", recoverySuffix: suffix },
                    "密码库已创建。",
                  );
              }}
            >
              <label className="vault-check">
                <input
                  type="checkbox"
                  checked={saved}
                  onChange={(event) => setSaved(event.target.checked)}
                />
                我已在其他安全位置保存恢复密钥
              </label>
              <label className="field">
                恢复密钥末尾 8 个字符
                <input
                  aria-label="恢复密钥末尾 8 个字符"
                  autoComplete="off"
                  value={suffix}
                  maxLength={8}
                  onChange={(event) => setSuffix(event.target.value)}
                  required
                />
              </label>
              <button
                className="button primary full"
                disabled={
                  app.busy || !saved || suffix !== view.recoveryKey.slice(-8)
                }
                type="submit"
              >
                {app.busy ? "正在创建…" : "确认保存并创建密码库"}
              </button>
            </form>
          )}
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (setup && password !== confirmation) return;
            const masterPassword = password;
            setPassword("");
            setConfirmation("");
            void app.perform(
              setup
                ? { kind: "prepare-setup", masterPassword }
                : { kind: "unlock", masterPassword },
            );
          }}
        >
          <p>
            {setup
              ? "设置独立的主密码。登录密码与主密码分别管理，账户登录不会自动解锁。"
              : "输入主密码以解锁。登录密码不能代替主密码。"}
          </p>
          <label className="field">
            主密码
            <input
              type="password"
              aria-label="主密码"
              autoComplete={setup ? "new-password" : "off"}
              value={password}
              minLength={setup ? 12 : 1}
              maxLength={1000}
              required
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {setup && (
            <>
              <label className="field">
                确认主密码
                <input
                  type="password"
                  aria-label="确认主密码"
                  autoComplete="new-password"
                  value={confirmation}
                  minLength={12}
                  maxLength={1000}
                  required
                  aria-invalid={Boolean(
                    confirmation && confirmation !== password,
                  )}
                  aria-describedby={
                    confirmation && confirmation !== password
                      ? "master-mismatch"
                      : undefined
                  }
                  onChange={(event) => setConfirmation(event.target.value)}
                />
              </label>
              {confirmation && confirmation !== password && (
                <p className="form-error" id="master-mismatch">
                  两次主密码不一致。
                </p>
              )}
            </>
          )}
          <button
            className="button primary full"
            type="submit"
            disabled={app.busy || (setup && password !== confirmation)}
          >
            {app.busy ? "正在处理…" : setup ? "生成恢复密钥" : "解锁密码库"}
          </button>
          {!setup && (
            <button
              className="text-button vault-recheck"
              type="button"
              disabled={app.busy}
              onClick={() => void app.perform({ kind: "inspect" })}
            >
              重新检查密码库状态
            </button>
          )}
        </form>
      )}
      {view.kind === "locked" && <VaultKeyChange app={app} method="recovery" />}
    </section>
  );
}
