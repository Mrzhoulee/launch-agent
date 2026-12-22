ALTER TABLE `actions` ADD `prospect_id` text REFERENCES prospects(id) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `prospects` ADD `email_search` text;--> statement-breakpoint
ALTER TABLE `prospects` ADD `email_search_at` integer;