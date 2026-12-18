-- The project is named FAE: attendee codes move from AEU-#### to FAE-####.
UPDATE attendees SET code = 'FAE-' || substr(code, 5) WHERE code LIKE 'AEU-%';
