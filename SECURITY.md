# 安全政策与官方渠道声明

## 开源许可与非商用边界

本项目 **云景 AI 插件（`xuan-cyx/yunjing-ai`）** 基于橙子（橙子是oranG）的开源项目「橙AIper」魔改，遵循 **MIT-NC（非商用）** 开源许可：

- 仅限个人学习、交流、研究及云景系列工作流非商用自用；
- **严禁**任何形式的收费倒卖、二次封装付费、付费入群或换皮冒充原创；
- 商业授权请联系：`1136286707@qq.com`。

## 唯一受信任的官方下载与更新源

请仅从以下官方渠道下载或检查更新，谨防第三方篡改包：

- **云景官网**：`https://yunjing0810.xyz`
- **GitHub 官方 Releases**：`https://github.com/xuan-cyx/yunjing-ai/releases`

## 客户端内置安全校验机制

1. **HTTPS 与域名白名单**：更新器仅允许连接 `https://*.yunjing0810.xyz` 与 GitHub 官方发布/资产域名（`api.github.com`、`github.com`、`raw.githubusercontent.com`、`objects.githubusercontent.com`、`release-assets.githubusercontent.com`），拒绝非 HTTPS 或未知跳转域名。
2. **安装包完整性校验（SHA256）**：热更包与全套包均随发布提供 `latest.json`，客户端下载后执行 SHA256 哈希核验，不匹配立即删除损坏文件。
3. **运行中任务保护与自动回滚**：覆盖更新前检测正在运行的生图/修图/同步/人像精修任务，采用独立脚本镜像替换并保留 `%APPDATA%\云景AI插件\` 与 `文档\云景AI\` 用户数据；异常自动回滚旧版本。

## 仓库只读保护说明

- 本仓库默认分支 `main` 与所有版本标签 `refs/tags/v*` 均已启用 GitHub Rulesets 只读防篡改保护（禁止删除、禁止强制覆盖、外部修改必须经 CODEOWNERS 审核），仅仓库拥有者可发布更新。
- 已关闭 GitHub Actions / Wiki / Projects 以收敛攻击面，并启用 Secret Scanning 与 Push Protection（若平台支持）。

## 漏洞与安全问题报告

如发现安全隐患、供应链风险或仿冒/倒卖行为，请勿在公开 Issue 中披露敏感细节，请通过以下方式联系维护者：

- 邮箱：`1136286707@qq.com`
- 云景反馈群：`QQ 750901162`
