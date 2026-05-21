CREATE TABLE `auth_creds` (
	`id` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`creds_json` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `auth_keys` (
	`type` text NOT NULL,
	`id` text NOT NULL,
	`value_json` text,
	PRIMARY KEY(`type`, `id`)
);
--> statement-breakpoint
CREATE TABLE `chats` (
	`jid` text PRIMARY KEY NOT NULL,
	`name` text,
	`is_group` integer DEFAULT false NOT NULL,
	`last_msg_at` integer,
	`unread` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`metadata_json` text
);
--> statement-breakpoint
CREATE TABLE `contacts` (
	`jid` text PRIMARY KEY NOT NULL,
	`name` text,
	`notify` text,
	`status` text,
	`verified_name` text
);
--> statement-breakpoint
CREATE TABLE `groups` (
	`jid` text PRIMARY KEY NOT NULL,
	`subject` text,
	`owner` text,
	`created_at` integer,
	`participants_json` text
);
--> statement-breakpoint
CREATE TABLE `kv` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text
);
--> statement-breakpoint
CREATE TABLE `message_media` (
	`msg_id` text PRIMARY KEY NOT NULL,
	`mime` text,
	`sha256` text,
	`path` text,
	`width` integer,
	`height` integer,
	`bytes` integer,
	FOREIGN KEY (`msg_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`chat_jid` text NOT NULL,
	`from_jid` text,
	`from_me` integer DEFAULT false NOT NULL,
	`ts` integer NOT NULL,
	`type` text NOT NULL,
	`body` text,
	`quoted_id` text,
	`status` integer,
	`raw_json` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `messages_chat_ts` ON `messages` (`chat_jid`,"ts" DESC);--> statement-breakpoint
CREATE INDEX `messages_ts` ON `messages` (`ts`);--> statement-breakpoint
CREATE TABLE `outbound_queue` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`chat_jid` text NOT NULL,
	`payload_json` text NOT NULL,
	`scheduled_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`idempotency_key` text,
	`sent_msg_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `queue_status_sched` ON `outbound_queue` (`status`,`scheduled_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `queue_idem` ON `outbound_queue` (`idempotency_key`);