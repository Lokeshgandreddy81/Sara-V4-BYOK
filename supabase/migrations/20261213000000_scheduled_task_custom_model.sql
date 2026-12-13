-- Scheduled tasks that use "custom-model" keep the provider's own model id and its provider so
-- unattended runs resolve the owner's credential for that provider.
ALTER TABLE scheduled_tasks ADD COLUMN IF NOT EXISTS custom_model TEXT;
ALTER TABLE scheduled_tasks ADD COLUMN IF NOT EXISTS custom_provider TEXT;
