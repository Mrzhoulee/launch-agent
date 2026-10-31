ALTER TABLE `workspaces` ADD `lookahead_hours` integer DEFAULT 48 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `quiet_start` integer DEFAULT 22;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `quiet_end` integer DEFAULT 7;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `paused` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `sender_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `voice` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `banned_words` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `alert_channel` text;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `last_alert_at` integer;