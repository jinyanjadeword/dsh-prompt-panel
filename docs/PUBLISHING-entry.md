# awesome-dsh-plugin 条目（提交用）

PR 只加**一个** YAML 文件：`data/plugins/jinyanjadeword__dsh-prompt-studio.yml`（文件名里的 `jinyanjadeword__dsh-prompt-studio` 用双下划线连接）。

```yaml
url: https://github.com/jinyanjadeword/dsh-prompt-studio
name: jinyanjadeword/dsh-prompt-studio
category: tools
description:
  en: Read and edit this conversation's system prompt section by section in a sidebar panel, with note bars, folding, drag-and-drop groups, added paragraphs and local presets.
  zh: 在右栏逐段查看并编辑本会话的系统提示词：注释栏、折叠、拖动分组、可停用的新增段落与本地预设。
```

要点（来自仓库的 `contributing.md` 与两条实际投稿记录）：

- `url` 必须与仓库地址**完全一致**（统一用 `https://github.com/jinyanjadeword/dsh-prompt-studio`，不要带 `.git`）。
- `name` 是 `owner/repo`。
- `category` 取一个有效值：`agi ui usage theme model identity session memory tools wsl browser vision voice docs skill workflow git notify dev security remote market fun`。这个插件做的是"改会话系统提示词 + 提供面板"，选 `tools`；想强调会话级也行，但一个插件只归一类。
- `description.en` 必填且**以句号结尾**；`description.zh` 可选。值里出现 `: `（冒号+空格）必须加引号，否则 YAML 解析失败——上面英文里的分号是刻意的，别改成冒号。
- 一个 PR 最多 3 个条目；一个插件一个文件。
- 仓库本身要求：`package.json` 里声明 `dsh.bundle`（本包已有），仓库公开可访问、有 README。
- 别手写 `npm:` 前缀，会被 CI 拒绝；npm 映射由 CI 从 `repository` 字段/包名推。

合并后站点与 `dshmarket` 会自动收录（通常一天内生效）；市场的一键安装读的是 npm 包，所以先 `npm publish` 再提 PR 体验最好。
