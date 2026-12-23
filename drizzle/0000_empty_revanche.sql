CREATE TABLE `audit` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant` text NOT NULL,
	`case_id` text,
	`actor` text NOT NULL,
	`role` text NOT NULL,
	`action` text NOT NULL,
	`resource` text NOT NULL,
	`detail` text NOT NULL,
	`request_id` text NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_case` ON `audit` (`tenant`,`case_id`,`created`);--> statement-breakpoint
CREATE TABLE `cases` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant` text NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`phone` text NOT NULL,
	`contact_key` text NOT NULL,
	`kind` text NOT NULL,
	`incident` text NOT NULL,
	`description` text NOT NULL,
	`source` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created` text NOT NULL,
	`updated` text NOT NULL,
	`token` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `case_dedup` ON `cases` (`tenant`,`contact_key`,`incident`,`kind`);--> statement-breakpoint
CREATE INDEX `case_tenant` ON `cases` (`tenant`,`created`);--> statement-breakpoint
CREATE TABLE `items` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant` text NOT NULL,
	`case_id` text NOT NULL,
	`kind` text NOT NULL,
	`dedupe` text NOT NULL,
	`status` text NOT NULL,
	`body` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created` text NOT NULL,
	`token` text NOT NULL,
	FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `item_dedup` ON `items` (`case_id`,`kind`,`dedupe`);--> statement-breakpoint
CREATE INDEX `item_case` ON `items` (`tenant`,`case_id`,`kind`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant` text NOT NULL,
	`case_id` text NOT NULL,
	`kind` text NOT NULL,
	`resource` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempt` integer DEFAULT 0 NOT NULL,
	`due` integer NOT NULL,
	`lease` integer DEFAULT 0 NOT NULL,
	`token` text NOT NULL,
	`error` text,
	`body` text NOT NULL,
	`created` text NOT NULL,
	`updated` text NOT NULL,
	FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `job_resource` ON `jobs` (`tenant`,`kind`,`resource`);--> statement-breakpoint
CREATE INDEX `job_due` ON `jobs` (`tenant`,`status`,`due`);--> statement-breakpoint
CREATE TABLE `leads` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant` text NOT NULL,
	`source` text NOT NULL,
	`event` text NOT NULL,
	`hash` text NOT NULL,
	`case_id` text NOT NULL,
	`created` text NOT NULL,
	FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lead_event` ON `leads` (`tenant`,`source`,`event`);--> statement-breakpoint
CREATE TABLE `rate_limits` (
	`id` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant` text NOT NULL,
	`role` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL
);

--> statement-breakpoint
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'Audit events are append-only'); END;
--> statement-breakpoint
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'Audit events are append-only'); END;
