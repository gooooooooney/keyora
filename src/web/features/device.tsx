import { Monitor, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import type { DemoController } from "../session/use-demo-session";

export function DevicePreview({ app }: { app: DemoController }) {
  const [snapshot, setSnapshot] = useState(() => app.service.snapshot());
  return (
    <section className="settings-page">
      <div className="page-heading">
        <h1>模拟另一设备</h1>
        <p>只读查看已经保存到内存模拟服务的记录。未提交草稿不会出现在这里。</p>
      </div>
      <div className="inline-note">
        <strong>此视图不是真实网络同步。</strong>
        <p>正式跨设备同步在技术验证阶段实现。</p>
      </div>
      <div className="device-toolbar">
        <span>
          <Monitor size={16} />
          另一台演示设备
        </span>
        <button
          className="button secondary"
          type="button"
          onClick={() => setSnapshot(app.service.snapshot())}
        >
          <RefreshCw size={14} />
          刷新模拟设备
        </button>
      </div>
      <section className="device-records" aria-label="模拟设备记录">
        {snapshot.records
          .filter((record) => record.deletedAt === null)
          .map((record) => (
            <div className="device-row" key={record.id}>
              <div>
                <strong>{record.name}</strong>
                <p>{record.username || "未填写用户名"}</p>
              </div>
              <span>版本 {record.revision}</span>
            </div>
          ))}
      </section>
      <Link className="text-button" to="/vault">
        返回密码库
      </Link>
    </section>
  );
}
