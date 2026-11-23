# Keyora 界面约定

## 任务与参考

用户通过表格查找账号、查看密码、完成编辑和恢复。模式为 Operate。

用户在 2026-11-20 要求改用 shadcn 的 b0 预设风格（`pnpm dlx shadcn@latest init --preset b0 --pointer`）：Base UI 组件、中性灰 (neutral) 基色、Inter 字体、默认圆角，按钮使用 pointer 光标。保持 Keyora 名称与钥匙图标。

用户在 2026-11-21 要求整体 UI 对齐 shadcn 官网（ui.shadcn.com）最经典的默认风格。字体改用自托管 Geist Variable / Geist Mono Variable（fontsource），Inter 保留为后备。圆角使用经典比例：--radius 0.625rem，sm = radius-4px、md = radius-2px、lg = radius、xl = radius+4px。控件对齐 shadcn 默认规格：按钮 h-9 px-4 rounded-md text-sm font-medium shadow-xs、主按钮 hover bg-primary/90、outline 按钮 border-input hover bg-accent、destructive 为实底红底白字；输入框 h-9 px-3 border-input bg-transparent shadow-xs；焦点统一为 border-ring + 3px ring-ring/50（不再用 outline）；正文 14px、辅助文字 12px、标题 600 字重 tracking-tight；卡片 rounded-xl border shadow-sm；弹出层 rounded-md border shadow-md、对话框 rounded-lg shadow-lg、遮罩黑 50%；表格表头 h-10 muted 中字重、行高 48px hover bg-muted/50；分段控件采用 shadcn Tabs 形态（bg-muted 容器 + 激活项白底 shadow-xs）。UI 组件（button/card/dropdown-menu）从 base-nova 尺寸改回经典默认尺寸。

## 视觉规则

主题变量与色值统一在 src/web/app/tailwind.css（shadcn neutral 经典默认主题），src/web/app/tokens.css 只保留旧布局 CSS 的别名，全部映射到主题变量。主按钮使用前景色与反色文字。错误操作使用红色（--destructive）实底，其余控件保持中性。浅色背景使用白色与近白色，深色背景使用黑色与近黑色，深色模式通过 `[data-theme="dark"]` 切换。

自托管 Geist Variable 与 Geist Mono Variable（@fontsource-variable），Inter Variable 后备。中文使用系统无衬线字体。页面不请求外部字体、图标或网站 favicon。

主体使用 1px 分隔线，圆角使用主题 --radius 比例（rounded-lg 等）。避免装饰性卡片、绿色底色、渐变、网格背景和大面积阴影。

桌面使用左侧分类和全宽账号表格。手机端保留账号、密码和操作列。账号名称进入详情，行内铅笔打开编辑。密码默认遮挡，每次只显示一条记录的密码。行操作菜单提供查看和复制。

表格和操作组件使用 shadcn/ui 的 Base UI 样式，Tailwind CSS v4 的语义色来自现有浅色和深色 token。

演示提示常驻顶部。异常选择与只读模拟设备入口收纳在演示菜单。普通操作、成功和错误反馈使用明确中文文案。修改未保存时保护离开操作，永久删除与整体替换要求确认。

焦点统一为 border-ring 加 3px 半透明 ring（同 shadcn focus-visible:ring-[3px]）。主题状态使用 aria-pressed。确认对话框使用原生 dialog 的焦点管理。行菜单使用 Base UI 的键盘导航。图标按钮提供动作名称。搜索可通过斜杠快捷键聚焦。

## 原型边界

认证、恢复和同步都是演示。模拟服务仅在内存中保存虚构数据，刷新后重置。锁定清除界面记录和草稿，但内存模拟服务不是安全存储。

备份页面明确说明模拟文件未加密，独立口令只是校验流程的一部分。正式入口继续隔离全部演示模块。
