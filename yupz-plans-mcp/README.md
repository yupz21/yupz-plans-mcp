# YUPZ PLANS MCP Server

Serverless Model Context Protocol (MCP) server for **YUPZ PLANS** on the Muse Connector Platform, designed for zero-cost deployment on Vercel.

## Endpoints

- `GET /mcp` (and `GET /`): Health-check returning server metadata and available tool names.
- `POST /mcp` (and `POST /`): Streamable HTTP JSON-RPC 2.0 endpoint supporting:
  - `initialize`
  - `notifications/initialized`
  - `tools/list`
  - `tools/call` (`get_daily_summary`, `add_daily_plan`, `log_nutrition_or_workout`, `get_spending_status`)

## Deploy to Vercel

1. Push `yupz-plans-mcp/` to a GitHub repository or run `vercel --prod` inside `yupz-plans-mcp/`.
2. Vercel automatically detects `api/mcp.ts` and applies `vercel.json` rewrites (`/mcp` -> `/api/mcp` and `/` -> `/api/mcp`).
3. Use `https://<your-vercel-domain>/mcp` as your MCP Server URL in the Muse Connector Platform.
