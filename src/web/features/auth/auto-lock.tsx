import { useState } from "react";
import { maxIdleMinutes, useVaultPreferences } from "../../session/preferences";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../ui/card";

export function AutoLockSetting() {
  const idleMinutes = useVaultPreferences((state) => state.idleMinutes);
  const setIdleMinutes = useVaultPreferences((state) => state.setIdleMinutes);
  const [draft, setDraft] = useState(String(idleMinutes));
  const parsed = Number(draft);
  const valid =
    draft !== "" &&
    Number.isInteger(parsed) &&
    parsed >= 0 &&
    parsed <= maxIdleMinutes;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>自动锁定</h2>
        </CardTitle>
        <CardDescription>
          闲置超过设定分钟数后，密码库自动锁定并清除内存中的明文。设置保存在当前浏览器，各设备互相独立。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <label className="field">
          闲置锁定分钟数
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={maxIdleMinutes}
            step={1}
            value={draft}
            aria-invalid={!valid || undefined}
            aria-describedby="auto-lock-help"
            onChange={(event) => {
              setDraft(event.target.value);
              const value = Number(event.target.value);
              if (
                event.target.value !== "" &&
                Number.isInteger(value) &&
                value >= 0 &&
                value <= maxIdleMinutes
              )
                setIdleMinutes(value);
            }}
            onBlur={() => {
              const next = valid ? parsed : idleMinutes;
              setIdleMinutes(next);
              setDraft(String(next));
            }}
          />
        </label>
        <p id="auto-lock-help" className="field-help">
          0–{maxIdleMinutes} 分钟。填 0
          表示不自动锁定；刷新页面、手动锁定或会话失效后仍需重新解锁。
        </p>
        {!valid && (
          <p className="form-error" role="alert">
            请输入 0–{maxIdleMinutes} 之间的整数分钟。
          </p>
        )}
      </CardContent>
    </Card>
  );
}
