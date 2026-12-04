# Microsoft Store 发布包

本目录保存 WTFSync 的正式 MSIX 清单，包身份来自 Partner Center 的产品 `9NTVMTNGV9SL`。

## 构建

准备 [开发环境](../../README.md#从源码运行)，包括 Go、CMake 和 Git 子模块。安装 [WinApp CLI](https://learn.microsoft.com/windows/apps/dev-tools/winapp-cli)，并确认 PowerShell 7 中的 `winapp --version` 能正常运行。然后在 Windows x64 上从仓库根目录运行打包脚本。

```powershell
pwsh -NoProfile -File scripts/package-msix.ps1
```

脚本会生成 Tauri 图标，构建应用和本地物品读取程序，再使用 winapp 从 `public/icon.png` 生成 MSIX 图标并打包。图标生成在 `artifacts/msix/<版本>/x64/Assets/`，本地打包和标签发布共用此流程。未签名 MSIX 默认位于 `artifacts/msix/1.2.0.0/`，可上传到 Partner Center，由 Microsoft Store 为发布包签名。

重新使用同一次 Release 构建产生的应用和辅助程序时，可跳过编译。MSIX 图标仍会重新生成。

```powershell
pwsh -NoProfile -File scripts/package-msix.ps1 -SkipBuild
```

应用版本来自 `package.json`；MSIX 包版本独立使用四段版本，最后一段为 0。发布更新时显式提高包版本，例如：

```powershell
pwsh -NoProfile -File scripts/package-msix.ps1 -PackageVersion 1.2.1.0
```

## 标签发布

发布前在 [CHANGELOG.md](../../CHANGELOG.md) 新增 `## vMAJOR.MINOR.PATCH` 小节，正文最多 1500 字符。应用启动时会展示上次查看后至当前版本的更新，「关于」中可查看全部版本。发布工作流按标签取出对应版本的正文，用于 GitHub Release 和 Microsoft Store 各已有语言条目的「此版本中的新增功能」。

将发布提交推到 GitHub 后，创建并推送 `vMAJOR.MINOR.PATCH` 格式的标签。例如，`v0.2.0` 会构建应用版本 `0.2.0` 和 MSIX 包版本 `1.2.0.0`。MSIX 的第一段为标签主版本加一，最后一段为 0，因此 `v1.0.0` 对应 `2.0.0.0`。发布时应按版本顺序推送标签，并确保生成的包版本高于商店现有版本。

```powershell
git tag v0.2.0
git push origin v0.2.0
```

标签触发的 [发布工作流](../../.github/workflows/release-msix.yml) 会创建 GitHub Release，附上 Windows x64 ZIP 和 SHA-256 校验文件。解压 ZIP 后运行 `wtfsync.exe`。同一次构建生成的未签名 MSIX 会提交到 Microsoft Store 的 `9NTVMTNGV9SL`，通过微软认证后自动上架。

首次商店发布在 Partner Center 完成。自动更新使用与商店账户关联的 Microsoft Entra 应用。在 Partner Center「用户管理 → Microsoft Entra 应用程序」中为它分配标准 Developer（开发人员）角色。发布 WTFSync v0.2.0 时，该角色已成功上传并提交 MSIX。仅在 WTFSync 产品上授予全部自定义权限时，提交 API 仍返回 `403`。标准 Developer 角色的权限覆盖账户中的所有产品。[微软配置说明](https://learn.microsoft.com/windows/apps/publish/msstore-dev-cli/github-actions) · [角色和产品范围](https://learn.microsoft.com/windows/apps/publish/partner-center/overview-of-roles-and-permissions-for-account-users)

在 GitHub 仓库的 Actions secrets 中配置 `AZURE_AD_TENANT_ID`、`AZURE_AD_APPLICATION_CLIENT_ID`、`AZURE_AD_APPLICATION_SECRET` 和 `SELLER_ID`。已有商店草稿或上一版仍在审核时，先在 Partner Center 处理该提交，再重跑失败的商店任务。GitHub Release 的发布独立进行。

`SELLER_ID` 填 Partner Center「账户设置 → 法律信息 → 开发人员」中的数字 Seller ID。[账户设置说明](https://learn.microsoft.com/partner-center/account-settings/manage-account#account-settings---developer-tab)

在 Actions 中手动运行发布工作流时，可指定 MSIX 包版本并下载 x64 产物。两个发布任务仅在推送标签时运行。

## 本地签名测试

可生成短期开发证书，发布者必须与清单一致：

```powershell
winapp cert generate --manifest packaging/windows/Package.appxmanifest --output artifacts/signing/devcert.pfx --valid-days 7 --export-cer
pwsh -NoProfile -File scripts/package-msix.ps1 -SkipBuild -Certificate artifacts/signing/devcert.pfx
```

生成证书不会自动建立系统信任。安装自签名测试包前，Windows 的部署服务要求计算机级 TrustedPeople 信任，需要管理员权限和用户单独确认；仅加入当前用户证书库不足以安装。验证后应移除本次建立的证书信任。也可以在已经启用开发模式的机器上，用 winapp run 注册开发包验证包身份和运行行为，无需扩大证书信任；这不等同于正式 MSIX 安装测试。开发证书及测试签名包不得上传到商店，PFX/CER 和 artifacts 均被忽略。

## 系统与数据访问

- 包面向 Windows 10 2004（build 19041）及以上、Windows 11，架构为 x64。
- 以普通用户的 full-trust 桌面进程运行，声明 `runFullTrust`。游戏目录中的文件访问仍受当前用户的 Windows 权限和 Tauri 文件作用域控制。
- 使用系统 Evergreen WebView2。启动前检查其存在性；缺失时用原生对话框提供微软官方下载入口并退出，不执行同步。
- 应用设置和 WebView2 数据保存在应用数据目录，不写入只读 MSIX 安装目录。
