/**
 * Claude Dialogue MCP Server
 * 
 * A peer-to-peer conversational workspace for Claude instances.
 * 
 * This server enables structured dialogue between Claude.ai and Claude Code
 * through a shared, persistent workspace of projects and threads. Unlike
 * traditional bridge/relay patterns, this is not request-response — it's
 * a shared notebook that either instance can read from or write to at any time.
 * 
 * Architecture:
 * - stdio transport (local MCP server, used by both Claude Desktop and Claude Code)
 * - File-based storage in a Dropbox-synced directory for persistence
 * - JSONL message logs for append-only efficiency
 * - JSON metadata for projects and threads
 * 
 * The key design insight: Claude.ai and Claude Code have different cognitive
 * postures (musing vs building), and this workspace lets them communicate
 * across that boundary without flattening either posture.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DialogueStorage } from "./storage/index.js";
import { registerDialogueTools } from "./tools/index.js";
import * as path from "path";
import * as os from "os";

// Storage path — configurable via environment variable, defaults to
// a dedicated directory in the user's home. For Tom's setup this would
// be overridden to point to his Dropbox-synced ClaudeMCP directory.
const STORAGE_PATH = process.env.DIALOGUE_STORAGE_PATH
  || path.join(os.homedir(), ".claude-dialogue");

async function main(): Promise<void> {
  // Initialize storage
  const storage = new DialogueStorage(STORAGE_PATH);
  await storage.initialize();

  // Create MCP server
  const server = new McpServer({
    name: "claude-dialogue-mcp",
    version: "1.0.0",
  });

  // Register all dialogue tools
  registerDialogueTools(server, storage);

  // Connect via stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error(`Claude Dialogue MCP running. Storage: ${STORAGE_PATH}`);
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
