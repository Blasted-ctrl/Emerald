/**
 * Phase 5: calendar events get reminders and per-occurrence deletions, and
 * can belong to an exam study plan (removed with the plan or the exam) and
 * be ticked off when done.
 */
export const migration004 = `
ALTER TABLE calendar_events ADD COLUMN reminder_minutes INTEGER;
ALTER TABLE calendar_events ADD COLUMN exdates TEXT;
ALTER TABLE calendar_events ADD COLUMN plan_exam_id TEXT REFERENCES exams(id) ON DELETE CASCADE;
ALTER TABLE calendar_events ADD COLUMN done_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_events_plan ON calendar_events(plan_exam_id);
`;
