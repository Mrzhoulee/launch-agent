CREATE TABLE `product_scans` (
	`id` text PRIMARY KEY NOT NULL,
	`url_key` text NOT NULL,
	`ip_hash` text,
	`workspace_id` text,
	`user_id` text,
	`report` text NOT NULL,
	`model` text DEFAULT '' NOT NULL,
	`cost_micros` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `product_scans_url_idx` ON `product_scans` (`url_key`,`created_at`);--> statement-breakpoint
CREATE INDEX `product_scans_ip_idx` ON `product_scans` (`ip_hash`,`created_at`);--> statement-breakpoint
CREATE INDEX `product_scans_created_idx` ON `product_scans` (`created_at`);