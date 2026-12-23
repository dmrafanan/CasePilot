CREATE TABLE `staff_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`token_hash` text NOT NULL,
	`invited_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`accepted_at` integer,
	`accepted_by` text,
	`accept_claim` text,
	`revoked_at` integer,
	`delivery` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_invite_hash` ON `staff_invites` (`token_hash`);--> statement-breakpoint
CREATE INDEX `staff_invite_email` ON `staff_invites` (`tenant`,`email`);--> statement-breakpoint
CREATE TABLE `staff_auth_limits` (
	`id` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `staff_members` (
	`user_id` text PRIMARY KEY NOT NULL,
	`tenant` text NOT NULL,
	`display_name` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`status` text NOT NULL,
	`provider` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_email` ON `staff_members` (`email`);--> statement-breakpoint
CREATE TABLE `staff_auth_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`refresh_lock` text,
	`refresh_lock_until` integer
);
--> statement-breakpoint
CREATE INDEX `staff_session_user` ON `staff_auth_sessions` (`user_id`);