import { call } from "./call";

/** Something the assistant created over MCP, still there. */
export type McpMade = {
  kind: "note" | "session" | "reminder";
  id: number;
  title: string;
  /** A note's space (none: the inbox). */
  space_id: number | null;
  /** A session's day, a reminder's date. */
  day: string | null;
  /** A session's times, a reminder's time (`start` only); none: at no set time. */
  start: string | null;
  end: string | null;
  created_at: string;
};

export type McpStatus = {
  /** This very executable, which AI clients start with `args`. */
  command: string;
  args: string[];
  /** The last client to connect, and when (local time). */
  client: { name: string; at: string } | null;
  activity: McpMade[];
};

export const mcp = {
  status: () => call<McpStatus>("mcp_status"),
};

/** Adds vity to Claude Code, for every project. */
export const claudeCodeCommand = (s: McpStatus) => `claude mcp add --scope user vity -- "${s.command}" ${s.args.join(" ")}`;

/** vity's entry in Claude Desktop's claude_desktop_config.json. */
export const claudeDesktopConfig = (s: McpStatus) =>
  JSON.stringify({ mcpServers: { vity: { command: s.command, args: s.args } } }, null, 2);
