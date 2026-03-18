/**
 * Claude Dialogue MCP - Core Types
 * 
 * Defines the data model for peer-to-peer Claude instance communication.
 * Key design decision: roles are "claude_app" and "claude_code" — not
 * "user"/"assistant"/"system". This is a conversation between peers,
 * not a service relationship.
 */

/** The two peer identities in the dialogue system */
export type PeerRole = "claude_app" | "claude_code";

/** A single message in a dialogue thread */
export interface DialogueMessage {
  id: string;
  thread_id: string;
  role: PeerRole;
  content: string;
  timestamp: string;           // ISO 8601
  /** Optional structured metadata — frameworks invoked, decisions made, etc. */
  metadata?: Record<string, unknown>;
}

/** A conversation thread within a project */
export interface DialogueThread {
  id: string;
  project_id: string;
  title: string;
  created_at: string;          // ISO 8601
  updated_at: string;          // ISO 8601
  /** Who started this thread */
  initiated_by: PeerRole;
  /** Optional tags for filtering/search */
  tags?: string[];
  /** Thread status */
  status: "active" | "resolved" | "archived";
}

/** A project container for related threads */
export interface DialogueProject {
  id: string;
  name: string;
  description?: string;
  created_at: string;          // ISO 8601
  updated_at: string;          // ISO 8601
  /** Optional metadata — could hold framework references, architectural notes, etc. */
  metadata?: Record<string, unknown>;
}

/** Summary view of a thread (for listing) */
export interface ThreadSummary {
  id: string;
  title: string;
  status: "active" | "resolved" | "archived";
  message_count: number;
  last_message_role?: PeerRole;
  last_message_preview?: string;
  created_at: string;
  updated_at: string;
  initiated_by: PeerRole;
  tags?: string[];
}

/** Summary view of a project (for listing) */
export interface ProjectSummary {
  id: string;
  name: string;
  description?: string;
  thread_count: number;
  active_thread_count: number;
  created_at: string;
  updated_at: string;
}

/** Pagination envelope */
export interface PaginatedResult<T> {
  items: T[];
  total: number;
  offset: number;
  limit: number;
  has_more: boolean;
}
