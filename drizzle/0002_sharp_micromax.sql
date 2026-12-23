CREATE TABLE `automation_approvals` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant` text NOT NULL,
	`conversation_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`policy_version` integer NOT NULL,
	`reason` text NOT NULL,
	`decision` text,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `approval_conversation` ON `automation_approvals` (`tenant`,`conversation_id`);--> statement-breakpoint
CREATE TABLE `automation_policies` (
	`tenant` text PRIMARY KEY NOT NULL,
	`body` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated` text NOT NULL
);
