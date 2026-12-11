import { Fingerprint } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink } from "react-router";
import {
  biometricModeDescription,
  clearWebBiometricForAccount,
  defaultBiometricStorage,
  detectWebBiometricCapability,
  normalizeAccountEmail,
  setBiometricOptedOut,
  useBiometricBridgeStore,
  withBiometricLabel,
} from "../../session/biometrics";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../ui/card";

export function BiometricUnlockSetting({ email }: { email: string }) {
  const store = useBiometricBridgeStore();
  const [fallbackBusy, setFallbackBusy] = useState(false);
  const [fallbackStatus, setFallbackStatus] = useState("");
  const syncedForEmail =
    normalizeAccountEmail(store.email) === normalizeAccountEmail(email);

  useEffect(() => {
    if (syncedForEmail) return;
    let cancelled = false;
    void Promise.all([
      detectWebBiometricCapability(),
      defaultBiometricStorage.get(email),
    ]).then(([capability, record]) => {
      if (cancelled) return;
      useBiometricBridgeStore.getState().sync({
        email,
        capability,
        checking: false,
        enrolled: capability.available && Boolean(record),
        mode: capability.available && record ? record.envelope.mode : null,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [email, syncedForEmail]);

  const capability = store.capability;
  const label = capability.label;
  const busy = store.busy || fallbackBusy;

  async function handleDisable() {
    if (store.actions) {
      await store.actions.disable();
      return;
    }
    setFallbackBusy(true);
    setFallbackStatus("");
    try {
      setBiometricOptedOut(true);
      await clearWebBiometricForAccount(email);
      useBiometricBridgeStore.getState().sync({
        enrolled: false,
        mode: null,
      });
      setFallbackStatus(`已关闭${label}快速解锁。`);
    } finally {
      setFallbackBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{withBiometricLabel("", label, "快速解锁")}</h2>
        </CardTitle>
        <CardDescription>
          {withBiometricLabel(
            "开启后，在此浏览器中可使用本机",
            label,
            "直接解锁密码库",
          )}
          ，无需每次输入主密码。主密码不会保存在本地；若当前设备无指纹或验证未通过，仍可输入主密码解锁。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3">
        {store.checking ? (
          <p className="field-help">正在检测当前设备的生物识别能力…</p>
        ) : !capability.available ? (
          <p className="field-help">
            {capability.reason ?? `当前设备或浏览器不支持${label}。`}
            解锁密码库时将使用主密码。
          </p>
        ) : store.enrolled ? (
          <>
            <p className="field-help">
              状态：已在此浏览器启用（{biometricModeDescription(store.mode)}
              ）。修改主密码、还原备份或退出登录后会自动清除。
            </p>
            <button
              className="button secondary"
              type="button"
              disabled={busy}
              onClick={() => void handleDisable()}
            >
              <Fingerprint size={15} aria-hidden="true" />
              {withBiometricLabel("关闭", label, "解锁")}
            </button>
          </>
        ) : store.vaultOpen && store.actions ? (
          <>
            <p className="field-help">
              {withBiometricLabel(
                "状态：未启用。点击下方按钮验证",
                label,
                "即可绑定当前密码库。",
              )}
            </p>
            <button
              className="button primary"
              type="button"
              disabled={busy}
              onClick={() => void store.actions?.enable()}
            >
              <Fingerprint size={15} aria-hidden="true" />
              {busy
                ? withBiometricLabel("正在验证", label, "…")
                : withBiometricLabel("启用", label, "解锁")}
            </button>
          </>
        ) : (
          <>
            <p className="field-help">
              {withBiometricLabel(
                "请先使用主密码解锁密码库，解锁后即可启用",
                label,
                "快速解锁。",
              )}
            </p>
            <NavLink className="button secondary" to="/vault">
              前往密码库
            </NavLink>
          </>
        )}
        {fallbackStatus && (
          <p className="field-help" role="status">
            {fallbackStatus}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
