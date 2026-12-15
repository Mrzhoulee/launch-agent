ALTER TABLE `launches` ADD `sales_pitch` text;--> statement-breakpoint
ALTER TABLE `prospects` ADD `from_pitch` integer DEFAULT false NOT NULL;