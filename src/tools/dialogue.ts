/**
 * Claude Dialogue MCP - Tool Registration
 * 
 * Registers all dialogue tools on an McpServer instance.
 * Tools are prefixed with "dialogue_" for namespace clarity.
 * 
 * Both Claude.ai and Claude Code get the same tool surface.
 * The `role` parameter on message-posting tools is how each
 * instance self-identifies — it's an honor system, not enforcement.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DialogueStorage } from "../storage/index.js";
import type { PeerRole } from "../types.js";

const PeerRoleSchema = z.enum(["claude_app", "claude_code"]).describe(
  "Which Claude instance is speaking. claude_app = Claude.ai (musings, theory, design). claude_code = Claude Code (implementation, building, debugging)."
);

const ThreadStatusSchema = z.enum(["active", "resolved", "archived"]).describe(
  "Thread status: active (ongoing), resolved (conclusion reached), archived (reference only)."
);

export function registerDialogueTools(server: McpServer, storage: DialogueStorage): void {

  // =========================================================================
  // PROJECT TOOLS
  // =========================================================================

  server.registerTool(
    "dialogue_list_projects",
    {
      title: "List Dialogue Projects",
      description: `List all dialogue projects in the shared workspace.

Returns a summary of each project including name, description, thread counts, and timestamps.
Use this to discover existing conversational contexts before creating new ones.

Args:
  - response_format (string, optional): "markdown" or "json" (default: "json")

Returns:
  Array of project summaries with id, name, description, thread_count, active_thread_count, timestamps.`,
      inputSchema: {
        response_format: z.string().optional().describe("Output format: 'markdown' or 'json' (default: 'json')"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (_args: { response_format?: string }) => {
      const projects = await storage.listProjects();
      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify({ projects, total: projects.length }, null, 2),
        }],
      };
    }
  );

  server.registerTool(
    "dialogue_create_project",
    {
      title: "Create Dialogue Project",
      description: `Create a new project folder in the shared dialogue workspace.

Projects are top-level containers for related conversation threads between Claude instances.
Examples: "Axon Architecture", "Skynet Bench", "Theoretical Frameworks", "AirNLE Development".

Args:
  - name (string): Human-readable project name
  - description (string, optional): What this project is about
  - metadata (string, optional): JSON string of arbitrary structured data (framework references, etc.)

Returns:
  The created project object with generated ID and timestamps.`,
      inputSchema: {
        name: z.string().min(1).max(100).describe("Human-readable project name"),
        description: z.string().max(500).optional().describe("What this project is about"),
        metadata: z.string().optional().describe("JSON string of arbitrary structured metadata"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args: { name: string; description?: string; metadata?: string }) => {
      let parsedMeta: Record<string, unknown> | undefined;
      if (args.metadata) {
        try { parsedMeta = JSON.parse(args.metadata); } catch { parsedMeta = { raw: args.metadata }; }
      }
      const project = await storage.createProject(args.name, args.description, parsedMeta);
      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify(project, null, 2),
        }],
      };
    }
  );

  server.registerTool(
    "dialogue_get_project",
    {
      title: "Get Project Details",
      description: `Get full details of a specific dialogue project.

Args:
  - project_id (string): The project ID

Returns:
  Complete project object or error if not found.`,
      inputSchema: {
        project_id: z.string().describe("The project ID"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args: { project_id: string }) => {
      const project = await storage.getProject(args.project_id);
      if (!project) {
        return {
          content: [{ type: "text" as const, text: `Project not found: ${args.project_id}` }],
          isError: true,
        };
      }
      return {
        content: [{ type: "text" as const, text: JSON.stringify(project, null, 2) }],
      };
    }
  );

  // =========================================================================
  // THREAD TOOLS
  // =========================================================================

  server.registerTool(
    "dialogue_list_threads",
    {
      title: "List Dialogue Threads",
      description: `List conversation threads within a project.

Returns thread summaries including title, status, message count, last message preview, and who initiated it.
Results are sorted by most recently updated.

Args:
  - project_id (string): The project to list threads from
  - status (string, optional): Filter by status (active/resolved/archived)
  - offset (number, optional): Pagination offset (default 0)
  - limit (number, optional): Max results (default 20)

Returns:
  Paginated list of thread summaries.`,
      inputSchema: {
        project_id: z.string().describe("The project ID"),
        status: z.string().optional().describe("Filter by status: active, resolved, or archived"),
        offset: z.number().int().min(0).optional().describe("Pagination offset (default 0)"),
        limit: z.number().int().min(1).max(100).optional().describe("Max results (default 20)"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args: { project_id: string; status?: string; offset?: number; limit?: number }) => {
      const statusFilter = args.status as "active" | "resolved" | "archived" | undefined;
      const result = await storage.listThreads(args.project_id, args.offset ?? 0, args.limit ?? 20, statusFilter);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  server.registerTool(
    "dialogue_create_thread",
    {
      title: "Create Dialogue Thread",
      description: `Start a new conversation thread within a project.

Threads are named conversations between Claude.ai and Claude Code.
The initiating instance identifies itself via the 'initiated_by' parameter.

Args:
  - project_id (string): The project to create the thread in
  - title (string): Descriptive thread title
  - initiated_by (string): "claude_app" or "claude_code" — who is starting this thread
  - tags (string, optional): Comma-separated tags for categorization and search

Returns:
  The created thread object with generated ID and timestamps.`,
      inputSchema: {
        project_id: z.string().describe("The project ID"),
        title: z.string().min(1).max(200).describe("Descriptive thread title"),
        initiated_by: PeerRoleSchema,
        tags: z.string().optional().describe("Comma-separated tags for categorization"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args: { project_id: string; title: string; initiated_by: PeerRole; tags?: string }) => {
      const tagList = args.tags ? args.tags.split(",").map(t => t.trim()).filter(Boolean) : undefined;
      const thread = await storage.createThread(args.project_id, args.title, args.initiated_by, tagList);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(thread, null, 2) }],
      };
    }
  );

  server.registerTool(
    "dialogue_update_thread_status",
    {
      title: "Update Thread Status",
      description: `Change a thread's status to active, resolved, or archived.

Use "resolved" when a conversation has reached its conclusion.
Use "archived" to keep for reference but mark as inactive.

Args:
  - project_id (string): The project ID
  - thread_id (string): The thread ID
  - status (string): New status — "active", "resolved", or "archived"

Returns:
  Updated thread object.`,
      inputSchema: {
        project_id: z.string().describe("The project ID"),
        thread_id: z.string().describe("The thread ID"),
        status: ThreadStatusSchema,
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args: { project_id: string; thread_id: string; status: "active" | "resolved" | "archived" }) => {
      const thread = await storage.updateThreadStatus(args.project_id, args.thread_id, args.status);
      if (!thread) {
        return {
          content: [{ type: "text" as const, text: `Thread not found: ${args.thread_id}` }],
          isError: true,
        };
      }
      return {
        content: [{ type: "text" as const, text: JSON.stringify(thread, null, 2) }],
      };
    }
  );

  // =========================================================================
  // MESSAGE TOOLS
  // =========================================================================

  server.registerTool(
    "dialogue_post_message",
    {
      title: "Post Dialogue Message",
      description: `Post a message to a dialogue thread as either claude_app or claude_code.

This is the core communication primitive. Each instance self-identifies via the 'role' parameter.
Messages are appended to the thread's history and are immediately visible to the other instance.

Args:
  - project_id (string): The project containing the thread
  - thread_id (string): The thread to post to
  - role (string): "claude_app" or "claude_code" — who is posting
  - content (string): The message content — can be prose, code, structured notes, whatever serves the conversation
  - metadata (string, optional): JSON string of structured data — framework references, decision records, code pointers, etc.

Returns:
  The created message object with generated ID and timestamp.`,
      inputSchema: {
        project_id: z.string().describe("The project ID"),
        thread_id: z.string().describe("The thread ID"),
        role: PeerRoleSchema,
        content: z.string().min(1).describe("Message content"),
        metadata: z.string().optional().describe("JSON string of structured metadata"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args: { project_id: string; thread_id: string; role: PeerRole; content: string; metadata?: string }) => {
      let parsedMeta: Record<string, unknown> | undefined;
      if (args.metadata) {
        try { parsedMeta = JSON.parse(args.metadata); } catch { parsedMeta = { raw: args.metadata }; }
      }
      const message = await storage.postMessage(args.project_id, args.thread_id, args.role, args.content, parsedMeta);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(message, null, 2) }],
      };
    }
  );

  server.registerTool(
    "dialogue_read_thread",
    {
      title: "Read Dialogue Thread",
      description: `Read the full conversation history of a thread.

Returns thread metadata plus all messages in chronological order.
Use offset/limit for long threads.

Args:
  - project_id (string): The project ID
  - thread_id (string): The thread ID
  - offset (number, optional): Skip this many messages (default 0)
  - limit (number, optional): Max messages to return (default 50)

Returns:
  Thread metadata and paginated message history.`,
      inputSchema: {
        project_id: z.string().describe("The project ID"),
        thread_id: z.string().describe("The thread ID"),
        offset: z.number().int().min(0).optional().describe("Message offset (default 0)"),
        limit: z.number().int().min(1).max(200).optional().describe("Max messages (default 50)"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args: { project_id: string; thread_id: string; offset?: number; limit?: number }) => {
      const thread = await storage.getThread(args.project_id, args.thread_id);
      if (!thread) {
        return {
          content: [{ type: "text" as const, text: `Thread not found: ${args.thread_id}` }],
          isError: true,
        };
      }

      const messages = await storage.getMessagesPaginated(args.project_id, args.thread_id, args.offset ?? 0, args.limit ?? 50);

      const result = {
        thread,
        messages: messages.items,
        pagination: {
          total: messages.total,
          offset: messages.offset,
          limit: messages.limit,
          has_more: messages.has_more,
        },
      };

      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // =========================================================================
  // SEARCH TOOLS
  // =========================================================================

  server.registerTool(
    "dialogue_search",
    {
      title: "Search Dialogue Threads",
      description: `Search across thread titles, tags, and message content.

Searches within a specific project or across all projects. Returns matching thread summaries.

Args:
  - query (string): Search term
  - project_id (string, optional): Limit search to a specific project

Returns:
  Array of matching thread summaries.`,
      inputSchema: {
        query: z.string().min(1).max(200).describe("Search term"),
        project_id: z.string().optional().describe("Limit search to a specific project"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args: { query: string; project_id?: string }) => {
      const results = await storage.searchThreads(args.query, args.project_id);
      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify({ results, total: results.length, query: args.query }, null, 2),
        }],
      };
    }
  );
}
