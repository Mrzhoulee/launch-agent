ALTER TABLE `launches` ADD `recap_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `launches_recap_token_unique` ON `launches` (`recap_token`);