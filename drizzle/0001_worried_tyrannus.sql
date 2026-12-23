CREATE TABLE `conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant` text NOT NULL,
	`visitor` text NOT NULL,
	`body` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`case_id` text,
	`created` text NOT NULL,
	`updated` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `conversation_visitor` ON `conversations` (`tenant`,`visitor`);