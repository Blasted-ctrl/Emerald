/**
 * Saved workspaces: a named split-view layout (what each pane shows, where
 * the divider sits) plus the quick tools shown in its top bar. Pane
 * references are "kind:id" strings; a pane whose target is deleted simply
 * opens the picker again.
 */
export const migration021 = `
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  template TEXT NOT NULL CHECK (template IN ('lecture', 'homework', 'exam', 'research', 'programming', 'math')),
  left_pane TEXT,
  right_pane TEXT,
  ratio REAL NOT NULL DEFAULT 0.5 CHECK (ratio BETWEEN 0.25 AND 0.75),
  tools TEXT NOT NULL DEFAULT '[]',
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  last_opened_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workspaces_opened ON workspaces(last_opened_at);
`;
