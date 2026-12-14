-- 022: Liquid becomes Orbit's default look (light glass, iOS-style).
-- Space was the old default and every business got it from the column default, so
-- nobody's "space" is a deliberate choice we can tell apart. Move them to Liquid;
-- Space stays in Appearance for anyone who wants it back.
ALTER TABLE business_profiles
  ALTER COLUMN appearance SET DEFAULT '{"theme":"liquid","brandColor":null,"avatarStyle":"initials","festivals":["diwali","christmas"]}';
UPDATE business_profiles
  SET appearance = jsonb_set(appearance, '{theme}', '"liquid"')
  WHERE appearance->>'theme' = 'space';
