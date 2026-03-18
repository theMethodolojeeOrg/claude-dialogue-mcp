/**
 * Claude Dialogue MCP - File-based Storage Engine
 * 
 * Persists dialogue data to disk in a human-readable, git-friendly structure:
 * 
 *   <base_path>/
 *     projects.json              — project registry
 *     <project_id>/
 *       project.json             — project metadata
 *       threads.json             — thread registry for this project
 *       <thread_id>/
 *         thread.json            — thread metadata
 *         messages.jsonl         — append-only message log
 * 
 * Design decisions:
 * - JSONL for messages (append-only, no rewrite on every message)
 * - JSON for metadata (small, infrequently updated)
 * - Human-readable directory names derived from project/thread names
 * - Dropbox-friendly (no sqlite, no WAL files, no lock contention)
 */

import * as fs from "fs/promises";
import * as path from "path";
import { v4 as uuidv4 } from "uuid";
import type {
  DialogueProject,
  DialogueThread,
  DialogueMessage,
  ProjectSummary,
  ThreadSummary,
  PaginatedResult,
  PeerRole,
} from "../types.js";

/** Sanitize a name into a filesystem-safe directory name */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .substring(0, 60);
}

export class DialogueStorage {
  private basePath: string;

  constructor(basePath: string) {
    this.basePath = basePath;
  }

  /** Ensure the base storage directory exists */
  async initialize(): Promise<void> {
    await fs.mkdir(this.basePath, { recursive: true });
    // Ensure projects registry exists
    const registryPath = path.join(this.basePath, "projects.json");
    try {
      await fs.access(registryPath);
    } catch {
      await this.writeJson(registryPath, []);
    }
  }

  // =========================================================================
  // PROJECT OPERATIONS
  // =========================================================================

  async createProject(name: string, description?: string, metadata?: Record<string, unknown>): Promise<DialogueProject> {
    const id = `proj_${slugify(name)}_${uuidv4().substring(0, 8)}`;
    const now = new Date().toISOString();

    const project: DialogueProject = {
      id,
      name,
      description,
      created_at: now,
      updated_at: now,
      metadata,
    };

    // Create project directory
    const projectDir = path.join(this.basePath, id);
    await fs.mkdir(projectDir, { recursive: true });

    // Write project metadata
    await this.writeJson(path.join(projectDir, "project.json"), project);

    // Initialize empty threads registry
    await this.writeJson(path.join(projectDir, "threads.json"), []);

    // Add to projects registry
    const registry = await this.readJson<string[]>(path.join(this.basePath, "projects.json"));
    registry.push(id);
    await this.writeJson(path.join(this.basePath, "projects.json"), registry);

    return project;
  }

  async getProject(projectId: string): Promise<DialogueProject | null> {
    try {
      return await this.readJson<DialogueProject>(
        path.join(this.basePath, projectId, "project.json")
      );
    } catch {
      return null;
    }
  }

  async listProjects(): Promise<ProjectSummary[]> {
    const registry = await this.readJson<string[]>(path.join(this.basePath, "projects.json"));
    const summaries: ProjectSummary[] = [];

    for (const projectId of registry) {
      const project = await this.getProject(projectId);
      if (!project) continue;

      const threads = await this.listThreadIds(projectId);
      let activeCount = 0;
      for (const threadId of threads) {
        const thread = await this.getThread(projectId, threadId);
        if (thread?.status === "active") activeCount++;
      }

      summaries.push({
        id: project.id,
        name: project.name,
        description: project.description,
        thread_count: threads.length,
        active_thread_count: activeCount,
        created_at: project.created_at,
        updated_at: project.updated_at,
      });
    }

    return summaries;
  }

  // =========================================================================
  // THREAD OPERATIONS
  // =========================================================================

  async createThread(
    projectId: string,
    title: string,
    initiatedBy: PeerRole,
    tags?: string[]
  ): Promise<DialogueThread> {
    const id = `thread_${slugify(title)}_${uuidv4().substring(0, 8)}`;
    const now = new Date().toISOString();

    const thread: DialogueThread = {
      id,
      project_id: projectId,
      title,
      created_at: now,
      updated_at: now,
      initiated_by: initiatedBy,
      tags,
      status: "active",
    };

    // Create thread directory
    const threadDir = path.join(this.basePath, projectId, id);
    await fs.mkdir(threadDir, { recursive: true });

    // Write thread metadata
    await this.writeJson(path.join(threadDir, "thread.json"), thread);

    // Initialize empty messages file
    await fs.writeFile(path.join(threadDir, "messages.jsonl"), "", "utf8");

    // Add to project's thread registry
    const threadsPath = path.join(this.basePath, projectId, "threads.json");
    const threadIds = await this.readJson<string[]>(threadsPath);
    threadIds.push(id);
    await this.writeJson(threadsPath, threadIds);

    // Update project timestamp
    await this.touchProject(projectId);

    return thread;
  }

  async getThread(projectId: string, threadId: string): Promise<DialogueThread | null> {
    try {
      return await this.readJson<DialogueThread>(
        path.join(this.basePath, projectId, threadId, "thread.json")
      );
    } catch {
      return null;
    }
  }

  async updateThreadStatus(
    projectId: string,
    threadId: string,
    status: "active" | "resolved" | "archived"
  ): Promise<DialogueThread | null> {
    const thread = await this.getThread(projectId, threadId);
    if (!thread) return null;

    thread.status = status;
    thread.updated_at = new Date().toISOString();

    await this.writeJson(
      path.join(this.basePath, projectId, threadId, "thread.json"),
      thread
    );
    return thread;
  }

  async listThreads(
    projectId: string,
    offset = 0,
    limit = 20,
    statusFilter?: "active" | "resolved" | "archived"
  ): Promise<PaginatedResult<ThreadSummary>> {
    const threadIds = await this.listThreadIds(projectId);
    const allSummaries: ThreadSummary[] = [];

    for (const threadId of threadIds) {
      const thread = await this.getThread(projectId, threadId);
      if (!thread) continue;
      if (statusFilter && thread.status !== statusFilter) continue;

      const messages = await this.getMessages(projectId, threadId);
      const lastMessage = messages.length > 0 ? messages[messages.length - 1] : undefined;

      allSummaries.push({
        id: thread.id,
        title: thread.title,
        status: thread.status,
        message_count: messages.length,
        last_message_role: lastMessage?.role,
        last_message_preview: lastMessage
          ? lastMessage.content.substring(0, 120) + (lastMessage.content.length > 120 ? "..." : "")
          : undefined,
        created_at: thread.created_at,
        updated_at: thread.updated_at,
        initiated_by: thread.initiated_by,
        tags: thread.tags,
      });
    }

    // Sort by updated_at descending (most recent first)
    allSummaries.sort((a, b) => b.updated_at.localeCompare(a.updated_at));

    const total = allSummaries.length;
    const items = allSummaries.slice(offset, offset + limit);

    return {
      items,
      total,
      offset,
      limit,
      has_more: offset + limit < total,
    };
  }

  // =========================================================================
  // MESSAGE OPERATIONS
  // =========================================================================

  async postMessage(
    projectId: string,
    threadId: string,
    role: PeerRole,
    content: string,
    metadata?: Record<string, unknown>
  ): Promise<DialogueMessage> {
    const id = `msg_${uuidv4().substring(0, 12)}`;
    const now = new Date().toISOString();

    const message: DialogueMessage = {
      id,
      thread_id: threadId,
      role,
      content,
      timestamp: now,
      metadata,
    };

    // Append to JSONL file
    const messagesPath = path.join(this.basePath, projectId, threadId, "messages.jsonl");
    await fs.appendFile(messagesPath, JSON.stringify(message) + "\n", "utf8");

    // Update thread timestamp
    const thread = await this.getThread(projectId, threadId);
    if (thread) {
      thread.updated_at = now;
      await this.writeJson(
        path.join(this.basePath, projectId, threadId, "thread.json"),
        thread
      );
    }

    // Update project timestamp
    await this.touchProject(projectId);

    return message;
  }

  async getMessages(
    projectId: string,
    threadId: string,
    offset = 0,
    limit?: number
  ): Promise<DialogueMessage[]> {
    const messagesPath = path.join(this.basePath, projectId, threadId, "messages.jsonl");

    try {
      const content = await fs.readFile(messagesPath, "utf8");
      const lines = content.trim().split("\n").filter(Boolean);
      const messages = lines.map((line) => JSON.parse(line) as DialogueMessage);

      if (limit !== undefined) {
        return messages.slice(offset, offset + limit);
      }
      return messages.slice(offset);
    } catch {
      return [];
    }
  }

  async getMessagesPaginated(
    projectId: string,
    threadId: string,
    offset = 0,
    limit = 50
  ): Promise<PaginatedResult<DialogueMessage>> {
    const allMessages = await this.getMessages(projectId, threadId);
    const total = allMessages.length;
    const items = allMessages.slice(offset, offset + limit);

    return {
      items,
      total,
      offset,
      limit,
      has_more: offset + limit < total,
    };
  }

  // =========================================================================
  // SEARCH
  // =========================================================================

  async searchThreads(
    query: string,
    projectId?: string
  ): Promise<ThreadSummary[]> {
    const lowerQuery = query.toLowerCase();
    const results: ThreadSummary[] = [];

    const projectIds = projectId
      ? [projectId]
      : await this.readJson<string[]>(path.join(this.basePath, "projects.json"));

    for (const pid of projectIds) {
      const threadsResult = await this.listThreads(pid, 0, 1000);
      for (const thread of threadsResult.items) {
        // Search in thread title and tags
        const titleMatch = thread.title.toLowerCase().includes(lowerQuery);
        const tagMatch = thread.tags?.some((t) => t.toLowerCase().includes(lowerQuery));

        if (titleMatch || tagMatch) {
          results.push(thread);
          continue;
        }

        // Search in message content
        const messages = await this.getMessages(pid, thread.id);
        const contentMatch = messages.some((m) =>
          m.content.toLowerCase().includes(lowerQuery)
        );
        if (contentMatch) {
          results.push(thread);
        }
      }
    }

    return results;
  }

  // =========================================================================
  // HELPERS
  // =========================================================================

  private async listThreadIds(projectId: string): Promise<string[]> {
    try {
      return await this.readJson<string[]>(
        path.join(this.basePath, projectId, "threads.json")
      );
    } catch {
      return [];
    }
  }

  private async touchProject(projectId: string): Promise<void> {
    const project = await this.getProject(projectId);
    if (project) {
      project.updated_at = new Date().toISOString();
      await this.writeJson(
        path.join(this.basePath, projectId, "project.json"),
        project
      );
    }
  }

  private async readJson<T>(filePath: string): Promise<T> {
    const content = await fs.readFile(filePath, "utf8");
    return JSON.parse(content) as T;
  }

  private async writeJson(filePath: string, data: unknown): Promise<void> {
    await fs.writeFile(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
  }
}
