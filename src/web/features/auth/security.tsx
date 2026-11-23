import { useState } from "react";
import { authenticate } from "../../../adapters/http/auth/client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../ui/card";

import { useNoticeToast } from "../../ui/sonner";

export function AccountSecurity({
  onSessionChanged,
}: {
  onSessionChanged(): Promise<void>;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useNoticeToast(notice);
  const mismatch = confirmation.length > 0 && newPassword !== confirmation;
  async function submit() {
    if (mismatch) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await authenticate("change-password", { currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
      setNotice("登录密码已更新，其他设备的会话已退出。");
      await onSessionChanged();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "密码更新失败，请重试。",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>修改登录密码</h2>
        </CardTitle>
        <CardDescription>
          此操作只更新账户的登录密码。密码库使用独立的主密码。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col items-start [&>.field]:w-full"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="field">
            当前登录密码
            <input
              type="password"
              autoComplete="current-password"
              required
              maxLength={128}
              value={currentPassword}
              onChange={(event) => {
                setCurrentPassword(event.target.value);
                setError("");
                setNotice("");
              }}
              disabled={busy}
            />
          </label>
          <label className="field">
            新登录密码
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
              value={newPassword}
              onChange={(event) => {
                setNewPassword(event.target.value);
                setError("");
                setNotice("");
              }}
              disabled={busy}
              aria-describedby="password-help"
            />
          </label>
          <p id="password-help" className="field-help">
            至少 12 个字符。修改成功后，其他设备会退出登录。
          </p>
          <label className="field">
            确认新登录密码
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
              value={confirmation}
              onChange={(event) => {
                setConfirmation(event.target.value);
                setError("");
              }}
              disabled={busy}
              aria-invalid={mismatch || undefined}
              aria-describedby={mismatch ? "confirm-password-error" : undefined}
            />
            {mismatch && (
              <span
                id="confirm-password-error"
                className="form-error"
                role="alert"
              >
                两次输入的新密码不一致。
              </span>
            )}
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button
            className="button primary"
            type="submit"
            disabled={busy || mismatch}
          >
            {busy ? "正在更新…" : "更新登录密码"}
          </button>
        </form>
      </CardContent>
    </Card>
  );
}
