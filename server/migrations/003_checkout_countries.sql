-- Check-out (leaving the venue) and re-entry, plus countries added by staff.
ALTER TABLE checkins ADD COLUMN IF NOT EXISTS direction text NOT NULL DEFAULT 'in' CHECK (direction IN ('in', 'out'));
ALTER TABLE checkins DROP CONSTRAINT IF EXISTS checkins_result_check;
ALTER TABLE checkins ADD CONSTRAINT checkins_result_check CHECK (result IN ('ok', 'duplicate', 'invalid', 'undone', 'not_checked_in'));
CREATE INDEX IF NOT EXISTS checkins_attendee_idx ON checkins (attendee_id, scanned_at);

-- checked_in_at stays the first arrival; last_in_at is the latest entry and checked_out_at the latest exit.
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS last_in_at timestamptz;
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS checked_out_at timestamptz;
UPDATE attendees SET last_in_at = checked_in_at WHERE last_in_at IS NULL AND checked_in_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS countries (
  name_en    text PRIMARY KEY,
  name_ar    text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
