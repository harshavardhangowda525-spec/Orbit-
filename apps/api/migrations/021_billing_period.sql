-- Existing subscriptions renew monthly. New period-based checkouts also keep their agreed total.
ALTER TABLE subscriptions
  ADD COLUMN billing_period text NOT NULL DEFAULT 'monthly' CHECK (billing_period IN ('monthly', 'yearly')),
  ADD COLUMN checkout_amount_paise integer CHECK (checkout_amount_paise >= 100);

CREATE UNIQUE INDEX admin_bulk_pricing_request ON admin_notifications
  ((data->>'businessId'), (data->>'requestId')) WHERE type = 'bulk_pricing';
