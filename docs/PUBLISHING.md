# 发布到 DSH 社区

这个包已经是标准形态的 DSH bundle：`package.json` 里的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，`dsh.client` 声明浏览器端 bundle，`files` 只收运行时文件、locale、`docs/`、`icon.svg` 和 README。

## 1. 先确认包名

当前包名 `@jinyanjadeword/dsh-prompt-studio`（scoped）。发布时**必须**带 `--access public`，否则会被当成私有包而失败。

| 文件 | 位置 |
| --- | --- |
| `package.json` | `name` |
| `cordis.patch.yml` | `insert[0].name` |
| `client.js` | `__ModuleLoader__.load({ id })` 与 `const ID = ...` |
| `index.js` | 模块注释与 `/prompt` 命令的 `definitionId` |

文件名里有空格或中文不影响 npm，但建议发布前把目录名也改成包名。

## 2. 打包自检

```powershell
$node = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
$pnpm = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs"
& $node $pnpm pack --pack-destination .
```

确认 tarball 里只有：`LICENSE`、`README.md`、`package.json`、`cordis.patch.yml`、`index.js`、`client.js`、`locale/*.json`、`docs/*`、`icon.svg`。`test/` 不应出现。

真实的安装形态验证过：把 tarball 直接交给 `plugin_manager` 的 `install_bundle` 安装，宿主能加载 `index.js`（`@deepseek-ai/*` 由 profile 的拦截层解析到安装目录），工具与 `/prompt` 命令都可用。发布后再用同一方式安装一次线上包复核。

## 3. 发布 npm

```powershell
npm login
npm publish --access public
```

scope 包必须加 `--access public`；`private` 字段必须已删除（本包已删）。

## 4. 上架市场

DSH 市场的列表不在市场仓库里，而是实时读 `awesome-dsh-plugin/awesome-dsh-plugin` 这份精选清单。**去那个仓库提 PR，加一条即可**，站点与市场会自动收录（通常一天内生效）。条目包含：名称、仓库链接、npm 包名、一句话描述、分类。

建议的分类：`tools`（它提供工具与面板），次选 `session`。

提交用的条目文案见 `docs/PUBLISHING-entry.md`。

## 5. 上架之后

- 用户安装方式：DSH「插件 → 添加插件」填 `@jinyanjadeword/dsh-prompt-studio`，或在市场里一键安装。
- 升级：改 `version` 后重新 `npm publish`；市场按 npm 版本号提示更新。
- 兼容性：`package.json` 的 `engines.dsh` 是 `>=0.2.1`，市场用它显示与当前宿主的兼容状态。
- 收录 ≠ 背书：README 里已写明「它会改写系统提示词」，这个提示不要删。
