# 发布流程（维护者）

发布到 npm 官方 registry 的包名是 `dsh-mcp-management-plus`。

## npm 发布有 2FA 硬要求

npm 规定：所有公开发布都必须有 **2FA**，或者使用开启了 **Bypass 2FA** 的
Granular Access Token。普通的 `npm login` / web 登录凭证不够。

2026-12-14 用 `npm profile get --json` 查到账号 `rainbowsea1231` 是 `"tfa": false`，
这时直接 `npm publish` 会得到：

```
E403 ... Two-factor authentication or granular access token with bypass 2fa enabled is required to publish packages.
```

解决办法（二选一）：

1. **给 npm 账号开 2FA**（npmjs.com → 头像 → Account Settings → Two-Factor
   Authentication，按页面提示添加 passkey / security key / authenticator）。
   开完后在**真正的交互终端**里执行 `npm publish`，按提示在浏览器里批准或输入验证码。
   （在非 TTY 的脚本/CI 终端里，npm 无法弹出这个 2FA 提示。）
2. **创建 Granular Access Token**：npmjs.com → Access Tokens → Generate New Token →
   Granular Access Token，给发布权限并勾选 **Bypass 2FA**。把 token 放到本机 npm
   配置或环境变量里，**不要提交进仓库、不要贴进 issue / 对话**。
   `npm token create --bypass-2fa ...` 也能建，但它要账号密码，网页里建更省事。

## 发一个新版本

```powershell
# 1. 版本号三处一起改
#    package.json version
#    src/host/constants.js PLUGIN_VERSION
#    CHANGELOG.md 增加同版本一节

# 2. 测试与打包检查（发布前必须全绿）
npm ci
npm test
npm run check
npm pack --dry-run

# 3. 提交、打标签、推到 fork
git add -A
git commit -m "release: dsh-mcp-management-plus x.y.z"
git tag -a vx.y.z -m "dsh-mcp-management-plus x.y.z"
git push fork HEAD:main
git push fork vx.y.z

# 4. 发布（在交互终端里；该账号需要先按上面开 2FA）
npm publish --access public --registry=https://registry.npmjs.org/
```

首次发布后也可以在 npm 包的 Settings → Trusted Publishing 里绑定本仓库的
GitHub Actions，以后用 OIDC 发版（需要先有已发布的包，才能配置）。

## 发布后核对

```powershell
npm view dsh-mcp-management-plus version dist-tags dist.tarball license --registry=https://registry.npmjs.org/
```

之后在 DSH 的插件页安装 `dsh-mcp-management-plus`；如果装过原版
`dsh-mcp-management`，先卸载原版（两者共用插件 id，不能同时启用）。
