-- Academic title (الدرجة العلمية), printed above the name on QR pages.
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS academic_title text;
