-- Dinner seating: numbered tables with a seat count, and the table each attendee sits at.
CREATE TABLE IF NOT EXISTS dinner_tables (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number      integer NOT NULL UNIQUE CHECK (number > 0),
  capacity    integer NOT NULL CHECK (capacity > 0),
  name        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS table_id uuid REFERENCES dinner_tables(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS attendees_table_idx ON attendees (table_id);
