# @plansays/coach

The coach tools: what an AI assistant can read and change in a Plan Says Run plan. This package also has a local test connector. It is a stdio MCP server that serves the tools over a Plan Says Run export file, so you can try the tools in Claude Code or Claude Desktop.

The Plan Says Run server serves the same tools at its `/mcp` address, over the runner's real plan, with sign-in and saved changes. See the server README (`packages/server/README.md`), Assistants. The stdio connector here is only for trying the tools without a server.

The connector reads the export file once. It previews changes but never saves anything: `apply_change` answers "Not saved" and later answers still see the old plan. It never writes a file.

## Build

From the repo root, with Node 24:

```
npm run build -w @plansays/engine && npm run build -w @plansays/coach
```

`npm run connector -w @plansays/coach -- <export.json>` is for trying it by hand: npm prints banners to stdout, which breaks the protocol. MCP clients should run `node <abs path>/packages/coach/dist/cli/connector.js` directly, as below.

## Claude Code

```
claude mcp add plansays-test -- node <abs path>/packages/coach/dist/cli/connector.js <abs path>/plan-says-run-YYYY-MM-DD.json
```

## Claude Desktop

Add this to the Claude Desktop config under `mcpServers`:

```json
{
  "mcpServers": {
    "plansays-test": {
      "command": "node",
      "args": [
        "<abs path>/packages/coach/dist/cli/connector.js",
        "<abs path>/plan-says-run-YYYY-MM-DD.json"
      ]
    }
  }
}
```

## Options

- `--today YYYY-MM-DD`: the date the connector treats as today. Default: your local date.
- `--grant plan=change,runs=see,...`: what the assistant may do, per category. Categories: `plan`, `runs`, `fitness`, `profile`, `strength`. Access: `none`, `see`, `change`. Categories you leave out keep the defaults: `plan` change, `runs` see, `fitness` see, `profile` see, `strength` change. A tool whose category is not granted is not listed.

Example: `--grant plan=see,strength=see,runs=none` lets the assistant read the plan and strength days but not your runs, and not change anything.

## Privacy

The export holds your health data. Tool results go to the model provider of the client you connect. Grant only what you want to share.
