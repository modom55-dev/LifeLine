CREATE TABLE `chatGroups` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`name` varchar(80) NOT NULL,
	`description` varchar(200) NOT NULL DEFAULT '',
	`everyone` boolean NOT NULL DEFAULT false,
	`leadersPost` boolean NOT NULL DEFAULT false,
	`sort` int NOT NULL DEFAULT 0,
	CONSTRAINT `chatGroups_id` PRIMARY KEY(`id`),
	CONSTRAINT `chatGroups_church_name` UNIQUE(`churchId`,`name`)
);
--> statement-breakpoint
CREATE TABLE `chatPeople` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`name` varchar(120) NOT NULL,
	`codeHash` varchar(64),
	`active` boolean NOT NULL DEFAULT true,
	`createdAt` datetime(3) NOT NULL,
	CONSTRAINT `chatPeople_id` PRIMARY KEY(`id`),
	CONSTRAINT `chatPeople_church_name` UNIQUE(`churchId`,`name`),
	CONSTRAINT `chatPeople_church_code` UNIQUE(`churchId`,`codeHash`)
);
--> statement-breakpoint
CREATE TABLE `chatMembers` (
	`groupId` int NOT NULL,
	`personId` int NOT NULL,
	`leader` boolean NOT NULL DEFAULT false,
	CONSTRAINT `chatMembers_pk` PRIMARY KEY(`groupId`,`personId`)
);
--> statement-breakpoint
CREATE TABLE `chatMessages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`groupId` int NOT NULL,
	`personId` int NOT NULL,
	`authorName` varchar(120) NOT NULL,
	`kind` enum('message','cover','availability') NOT NULL DEFAULT 'message',
	`body` text NOT NULL,
	`createdAt` datetime(3) NOT NULL,
	`reportedAt` datetime(3),
	`removedAt` datetime(3),
	CONSTRAINT `chatMessages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `chatAnswers` (
	`messageId` int NOT NULL,
	`personId` int NOT NULL,
	`name` varchar(120) NOT NULL,
	`answer` enum('yes','no','maybe') NOT NULL,
	CONSTRAINT `chatAnswers_pk` PRIMARY KEY(`messageId`,`personId`)
);
--> statement-breakpoint
ALTER TABLE `chatGroups` ADD CONSTRAINT `chatGroups_churchId_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chatPeople` ADD CONSTRAINT `chatPeople_churchId_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chatMembers` ADD CONSTRAINT `chatMembers_groupId_fk` FOREIGN KEY (`groupId`) REFERENCES `chatGroups`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chatMembers` ADD CONSTRAINT `chatMembers_personId_fk` FOREIGN KEY (`personId`) REFERENCES `chatPeople`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chatMessages` ADD CONSTRAINT `chatMessages_groupId_fk` FOREIGN KEY (`groupId`) REFERENCES `chatGroups`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chatAnswers` ADD CONSTRAINT `chatAnswers_messageId_fk` FOREIGN KEY (`messageId`) REFERENCES `chatMessages`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `chatMessages_group_idx` ON `chatMessages` (`groupId`,`id`);
