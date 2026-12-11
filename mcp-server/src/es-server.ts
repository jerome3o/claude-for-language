/**
 * The Spanish app's MCP server (西语口语) — the connector at `<origin>/es/mcp` (docs/MCP.md "Two
 * connectors"). Its OAuth grant is for the learner's SPANISH-app account (oauth/handler.ts resolves
 * the (e-mail, 'es') account; the token's audience is `/es/mcp`), and it offers ONLY the Spanish
 * tools (tools/es.ts) — none of the Chinese app's tools, so nothing here can reach a Chinese-app
 * account or anyone else's data. Its own Durable Object class (MCP_ES_OBJECT, SQLite-backed).
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { McpAgent } from 'agents/mcp';
import type { Env, Props } from './types.js';
import { ApiClient } from './api.js';
import type { ToolContext } from './tools/context.js';
import { ES_INSTRUCTIONS, registerEsTools } from './tools/es.js';

export class SpanishLearningMCP extends McpAgent<Env, Record<string, never>, Props> {
  server = new McpServer(
    { name: '西语口语 · Spanish app', version: '1.0.0' },
    { instructions: ES_INSTRUCTIONS },
  );

  async init() {
    const props = this.props!;
    // The OAuth layer already refused a Chinese-app grant here (token audience + requireLiveUser);
    // never register a tool for one that slipped through.
    if (props.app !== 'es') return;
    const ctx: ToolContext = {
      server: this.server,
      env: this.env,
      userId: props.userId,
      userName: props.userName,
      userEmail: props.userEmail,
      api: new ApiClient(this.env, props.userId),
    };
    registerEsTools(ctx);
  }
}
