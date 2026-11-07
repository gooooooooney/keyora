import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  KeyRound,
  LockKeyhole,
  Mail,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useReducer, useState } from "react";
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useMatch,
  useNavigate,
} from "react-router";
import { demoSessionReducer } from "../../adapters/demo/session";
import type { VaultRecord } from "../../core/domain/vault";

function RecordDetail({
  record,
  onRemove,
}: {
  record: VaultRecord;
  onRemove: () => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <section className="record-detail" aria-label="账号详情">
      <Link className="back-link" to="/vault">
        <ArrowLeft size={16} />
        返回账号列表
      </Link>
      <div className="record-avatar large">
        <KeyRound size={26} aria-hidden="true" />
      </div>
      <h2>{record.name}</h2>
      <p className="muted">虚构账号，仅用于体验</p>
      <dl>
        <div>
          <dt>用户名</dt>
          <dd>{record.username}</dd>
        </div>
        <div>
          <dt>密码</dt>
          <dd className="password-value">
            <span>{visible ? record.password : "••••••••••••"}</span>
            <button
              className="text-button"
              type="button"
              onClick={() => setVisible(!visible)}
            >
              {visible ? "隐藏密码" : "显示密码"}
            </button>
          </dd>
        </div>
        <div>
          <dt>网站</dt>
          <dd>{record.website}</dd>
        </div>
      </dl>
      <div className="detail-footnote">
        <p>此操作只影响本次演示。重置后会恢复。</p>
        <button
          className="text-button remove-button"
          type="button"
          onClick={onRemove}
        >
          <Trash2 size={15} />
          移除此示例
        </button>
      </div>
    </section>
  );
}

function DemoVault() {
  const [session, dispatch] = useReducer(demoSessionReducer, {
    kind: "locked",
  });
  const [notice, setNotice] = useState("");
  const match = useMatch("/vault/items/:id");
  const navigate = useNavigate();
  const record =
    session.kind === "unlocked"
      ? session.records.find((item) => item.id === match?.params.id)
      : undefined;
  function reset() {
    dispatch({ type: "reset" });
    setNotice("演示已重置，示例账号将在下次进入时恢复。");
    navigate("/vault");
  }
  return (
    <div className="app-shell">
      <div className="demo-banner">
        <ShieldCheck size={15} aria-hidden="true" />
        <span>演示环境，请勿输入真实密码</span>
        <span className="banner-note">数据仅保留在当前页面</span>
      </div>
      <header className="app-header">
        <Link className="brand" to="/vault" aria-label="Keyora 首页">
          <span className="brand-symbol">
            <KeyRound size={21} aria-hidden="true" />
          </span>
          Keyora
        </Link>
        <div className="header-actions">
          <button
            className="quiet-button reset-button"
            type="button"
            onClick={reset}
          >
            <RotateCcw size={16} aria-hidden="true" />
            <span>重置演示</span>
          </button>
          {session.kind === "unlocked" ? (
            <button
              className="quiet-button"
              type="button"
              onClick={() => {
                dispatch({ type: "lock" });
                setNotice("密码库已锁定。");
              }}
            >
              <LockKeyhole size={16} aria-hidden="true" />
              锁定
            </button>
          ) : (
            <span className="lock-status">
              <LockKeyhole size={14} aria-hidden="true" />
              已锁定
            </span>
          )}
        </div>
      </header>
      <div className="notice" role="status">
        {notice}
      </div>
      {session.kind === "locked" ? (
        <main className="locked-main">
          <section className="unlock-panel" aria-labelledby="unlock-heading">
            <div className="lock-mark">
              <LockKeyhole size={30} strokeWidth={1.5} aria-hidden="true" />
            </div>
            <h1 id="unlock-heading">打开你的密码库</h1>
            <p className="unlock-description">
              在一个安静的地方，整理日常账号。
            </p>
            <div className="demo-explanation">
              <p>先用示例账号体验</p>
              <p>无需注册，也无需输入主密码。这里的账号均为虚构数据。</p>
            </div>
            <button
              className="primary-button"
              type="button"
              onClick={() => {
                dispatch({ type: "unlock" });
                setNotice("");
              }}
            >
              进入演示密码库
              <ArrowRight size={18} aria-hidden="true" />
            </button>
            <p className="unlock-note">
              <LockKeyhole size={13} aria-hidden="true" />
              刷新页面后，密码库会重新锁定
            </p>
          </section>
          <footer className="locked-footer">
            Keyora<span>私人密码库 · 体验原型</span>
          </footer>
        </main>
      ) : (
        <main className={`vault-layout ${match ? "has-selection" : ""}`}>
          <aside className="sidebar" aria-label="密码库导航">
            <h1>我的密码库</h1>
            <Link className="nav-item active" to="/vault">
              <KeyRound size={17} aria-hidden="true" />
              全部账号<span>{session.records.length}</span>
            </Link>
            <div className="sidebar-note">
              <ShieldCheck size={18} aria-hidden="true" />
              <p>
                正在浏览虚构数据。
                <br />
                你的真实密码无需出场。
              </p>
            </div>
          </aside>
          <section className="record-list" aria-labelledby="list-heading">
            <div className="list-heading">
              <h2 id="list-heading">全部账号</h2>
              <span>{session.records.length} 个示例</span>
            </div>
            <p className="list-description">选择一个账号查看详情</p>
            {session.records.length === 0 ? (
              <div className="empty-list">
                <p>示例已全部移除</p>
                <button className="text-button" onClick={reset} type="button">
                  重置演示，重新体验
                </button>
              </div>
            ) : (
              <ul>
                {session.records.map((item) => (
                  <li key={item.id}>
                    <Link
                      className={`record-link ${record?.id === item.id ? "selected" : ""}`}
                      to={`/vault/items/${item.id}`}
                      aria-current={record?.id === item.id ? "page" : undefined}
                    >
                      <span className="record-avatar">
                        <Mail size={19} aria-hidden="true" />
                      </span>
                      <span className="record-summary">
                        <strong>{item.name}</strong>
                        <span>{item.username}</span>
                      </span>
                      <ChevronRight
                        className="record-chevron"
                        size={16}
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <p className="list-footer">此阶段仅提供示例浏览、锁定与重置。</p>
          </section>
          {record ? (
            <RecordDetail
              key={record.id}
              record={record}
              onRemove={() => {
                dispatch({ type: "remove", id: record.id });
                setNotice("已从本次演示移除示例。重置可恢复。");
                navigate("/vault");
              }}
            />
          ) : (
            <section className="detail-placeholder">
              <KeyRound size={32} strokeWidth={1.3} aria-hidden="true" />
              <h2>{match ? "此示例不存在" : "账号详情，尽在此处"}</h2>
              <p>
                {match
                  ? "请返回列表，选择其他示例账号。"
                  : "从左侧选择一个账号，查看用户名和密码。"}
              </p>
              {match ? (
                <Link className="back-link" to="/vault">
                  返回账号列表
                </Link>
              ) : null}
            </section>
          )}
        </main>
      )}
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/vault/*" element={<DemoVault />} />
        <Route path="*" element={<Navigate to="/vault" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
