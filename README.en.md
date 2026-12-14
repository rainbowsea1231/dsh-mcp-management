[简体中文](README.md) | **English**

# DeepSeek Harness MCP Management · Plus

> A community-maintained fork of [benzBrake/dsh-mcp-management](https://github.com/benzBrake/dsh-mcp-management) **1.1.1** (MIT — see [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md)). npm package: `dsh-mcp-management-plus`. Not affiliated with the original author.

Manage MCP servers in the DeepSeek Harness (DSH) web interface: add local commands or remote services, import configuration from JSON, and test connections or enable and disable project MCP servers from your session.

## What Plus adds over upstream 1.1.1

- **Fixes the HTTP 400 on recent DSH releases**: the `POST /api/mcp-management` Fetch route now declares the required `requestBody: 'buffered'`. On DSH 0.2.3-alpha.4+ (including 0.3.0-rc.2), opening **Settings → MCP** no longer fails with `transport failure for /api/mcp-management: HTTP 400`.
- **Cross-scope copy**: every server row in **Settings → MCP** gets a **Copy to project** / **Copy to global** button. It copies the saved configuration (including its enabled state) into the other scope without touching the source; if the target already has a server with the same name, you are asked before it is replaced.
- Package rename, license text, attribution, tests and docs; protocol revision is now 4, so restart DeepSeek Harness after a hot plugin update.

> **Do not enable both versions at once.** They share plugin id `mcp-management` and route `/api/mcp-management`. Uninstall `dsh-mcp-management` in the DSH Plugins page before installing this package. Existing `mcp.yml` and `.dsh/mcp.yml` files are reused as-is.

| Scope | Use case | Default configuration file |
| --- | --- | --- |
| Global | Available across all projects in the current DSH profile | `<DSH_HOME>/profiles/<profile>/mcp.yml` |
| Project | Available only in sessions for that project directory | `<project>/.dsh/mcp.yml` |

## Installation

Requires DeepSeek Harness **0.2.2-rc.1 or later**.

1. In the DSH sidebar, open **Plugins → Add Plugin** and enter `dsh-mcp-management-plus`. If `dsh-mcp-management` is already installed, uninstall it first.
2. Click **Install → Enable Now**, then restart DeepSeek Harness when prompted.
3. Open **Settings → MCP**.

If the package does not appear in the plugin page, switch the package source to the **official npm registry** and try again.

## Add and test an MCP server

1. In **Settings → MCP**, choose **Global** or **Project**. For a project server, first confirm the project directory: select a workspace from **Known Projects** or enter an absolute path.
2. Click **Add MCP**. For a local service, choose **stdio** and enter the launch command and arguments. For a remote service, choose **Streamable HTTP** and enter the MCP URL and any required headers. To import an existing `mcpServers` configuration, click **Paste JSON Import** and import it after reviewing the preview.
3. Save, then click **Test** next to the server. On success the panel shows the number of available tools and the connection time. New tools become available in the next session request.

Imports skip duplicate names by default. To replace a server in the current scope, select **Overwrite duplicates** in the preview. Use **Copy as JSON** on the edit page to back up or share a server configuration; remove secrets from headers and environment variables before sharing.

### Copy to the other scope

In **Settings → MCP**:

- On the Global tab, click **Copy to project** on a server to write it into the selected project's `.dsh/mcp.yml`.
- On the Project tab, click **Copy to global** to write it into `<DSH_HOME>/profiles/<profile>/mcp.yml`.
- If the target already has a server with the same name, you are asked to confirm the replacement; cancelling changes nothing.
- Only the saved configuration is copied — disabled state, environment variables, headers and timeout are preserved. The source is untouched. A broken target file must be repaired or rebuilt first.

## Manage servers in workspaces and sessions

| Entry point | Actions |
| --- | --- |
| **Settings → MCP** | Add, edit, delete, import, test, enable or disable, and copy servers across scopes |
| **Workspace → ⋯ → Manage MCP** | Manage project MCP servers for the selected workspace |
| **Session → MCP** | View the current project configuration, test, enable or disable project servers, and view a read-only list of global servers |
| **Session input** | Run `/mcp list` or `/mcp help`; the web `/mcp` picker can enable or disable servers directly |

## FAQ

- **The test succeeds, but tools do not appear in the session:** Check that the server is enabled and the correct project directory is selected, then start the next request. If tools are still missing, check the mount errors in the panel and make sure no server has the same name in both scopes.
- **After updating, `/mcp` is missing or the project list is incomplete:** Restart DeepSeek Harness and refresh the browser. You can also type the project's absolute path in Settings before restarting.
- **Changes made by editing the configuration file have not taken effect:** Wait briefly or click **Reload**. If YAML is broken, fix it and reload; the plugin retains the previous working mount.
- **You see `already in use`:** Check for a server with the same name in both scopes. If the Global page detects an older configuration, click **Migrate to mcp.yml**; the original configuration is backed up first.
- **Coming from the original package:** Make sure `dsh-mcp-management` is uninstalled and `dsh-mcp-management-plus` is enabled in the DSH Plugins page, then restart DSH. Both packages cannot be enabled at the same time.

## Further reading

- `/mcp` commands, JSON import format, YAML examples and configuration states: [upstream usage reference](https://github.com/benzBrake/dsh-mcp-management/blob/HEAD/docs/usage.md).
- Local development, testing and maintenance: [upstream development guide](https://github.com/benzBrake/dsh-mcp-management/blob/HEAD/docs/development.md); this fork's changes and release notes: [docs/FORK.md](docs/FORK.md).
- Release history: [CHANGELOG.md](CHANGELOG.md). Report issues at [this fork's GitHub Issues](https://github.com/rainbowsea1231/dsh-mcp-management/issues).
- License: [MIT](LICENSE); provenance and attribution: [NOTICE.md](NOTICE.md).
