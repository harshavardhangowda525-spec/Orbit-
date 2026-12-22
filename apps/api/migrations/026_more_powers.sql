-- 026: Outlook Calendar, Google Sheets and Google reviews.
-- Outlook keeps its own event id, so a business can use both calendars at once.
ALTER TABLE bookings ADD COLUMN outlook_event_id text;

-- Reviews brought in from Google: their id there, so none is imported twice.
ALTER TABLE reviews ADD COLUMN external_id text;
CREATE UNIQUE INDEX reviews_external ON reviews (business_id, platform, external_id) WHERE external_id IS NOT NULL;
