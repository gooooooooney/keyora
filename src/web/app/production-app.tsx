import { KeyRound } from "lucide-react";

export function App() {
  return (
    <main className="production-state">
      <KeyRound size={32} aria-hidden="true" />
      <h1>Keyora 尚未开放</h1>
      <p>正式密码库正在准备中。当前版本不提供登录或密码存储。</p>
    </main>
  );
}
