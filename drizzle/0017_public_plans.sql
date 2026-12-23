ALTER TABLE `launches` ADD `share_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `launches_share_token_unique` ON `launches` (`share_token`);