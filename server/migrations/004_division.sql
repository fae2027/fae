-- Engineering division (الشعبة) of each attendee.
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS division text;
CREATE INDEX IF NOT EXISTS attendees_division_idx ON attendees (division);
