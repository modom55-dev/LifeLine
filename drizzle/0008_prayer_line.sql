CREATE TABLE `prayerMessages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`kind` enum('text','voicemail') NOT NULL,
	`fromNumber` varchar(32) NOT NULL,
	`body` text,
	`callSid` varchar(64),
	`recordingUrl` varchar(500),
	`recordingSeconds` int,
	`status` enum('new','prayed') NOT NULL DEFAULT 'new',
	`createdAt` datetime(3) NOT NULL,
	CONSTRAINT `prayerMessages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `prayerMessages` ADD CONSTRAINT `prayerMessages_churchId_churches_id_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `prayerMessages_church_idx` ON `prayerMessages` (`churchId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `prayerMessages_call_idx` ON `prayerMessages` (`callSid`);