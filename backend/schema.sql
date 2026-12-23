-- Notable database structure (no data). Load with: mysql -u <user> -p notable_db < backend/schema.sql
-- The API also adds newer tables and columns on startup, so this file and the app stay in step.

CREATE TABLE IF NOT EXISTS `user_categories` (
  `category_id` int NOT NULL AUTO_INCREMENT,
  `category_name` varchar(50) DEFAULT NULL,
  PRIMARY KEY (`category_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Every sign-up is an end user; the API looks this row up by name.
INSERT INTO `user_categories` (`category_name`)
SELECT 'end_users' WHERE NOT EXISTS (SELECT 1 FROM `user_categories` WHERE `category_name` = 'end_users');

CREATE TABLE IF NOT EXISTS `users` (
  `user_id` int NOT NULL AUTO_INCREMENT,
  `category_id` int DEFAULT NULL,
  `first_name` varchar(100) DEFAULT NULL,
  `last_name` varchar(100) DEFAULT NULL,
  `birthday` date DEFAULT NULL,
  `gender` varchar(20) DEFAULT NULL,
  `email` varchar(100) DEFAULT NULL,
  `username` varchar(50) DEFAULT NULL,
  `user_password` varchar(255) DEFAULT NULL,
  `avatar_color` varchar(20) DEFAULT NULL,
  `daily_goal` smallint DEFAULT NULL,
  `demo_expires_at` datetime DEFAULT NULL,
  `is_official` tinyint NOT NULL DEFAULT 0,
  PRIMARY KEY (`user_id`),
  KEY `category_id` (`category_id`),
  KEY `users_demo_expires` (`demo_expires_at`),
  CONSTRAINT `users_ibfk_1` FOREIGN KEY (`category_id`) REFERENCES `user_categories` (`category_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `folders` (
  `folder_id` int NOT NULL AUTO_INCREMENT,
  `folder_name` varchar(100) DEFAULT NULL,
  `folder_description` varchar(200) DEFAULT NULL,
  `user_id` int DEFAULT NULL,
  PRIMARY KEY (`folder_id`),
  KEY `fk_folder_users` (`user_id`),
  CONSTRAINT `fk_folder_users` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `card_stack` (
  `stack_id` int NOT NULL AUTO_INCREMENT,
  `stack_title` varchar(60) DEFAULT NULL,
  `stack_description` varchar(200) DEFAULT NULL,
  `is_archived` tinyint(1) DEFAULT NULL,
  `folder_id` int DEFAULT NULL,
  `user_id` int DEFAULT NULL,
  `bg_color` varchar(20) DEFAULT NULL,
  `border_color` varchar(20) DEFAULT NULL,
  `visibility` varchar(30) DEFAULT NULL,
  `cover_image` varchar(255) DEFAULT NULL,
  `tags` varchar(400) DEFAULT NULL,
  `share_token` char(22) DEFAULT NULL,
  `share_copies` int NOT NULL DEFAULT 0,
  `published_at` datetime DEFAULT NULL,
  PRIMARY KEY (`stack_id`),
  UNIQUE KEY `card_stack_share_token` (`share_token`),
  KEY `card_stack_visibility` (`visibility`, `published_at`),
  KEY `fk_card_stack_folder` (`folder_id`),
  KEY `user_id` (`user_id`),
  CONSTRAINT `card_stack_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`),
  CONSTRAINT `fk_card_stack_folder` FOREIGN KEY (`folder_id`) REFERENCES `folders` (`folder_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `card_stack_questions` (
  `card_id` int NOT NULL AUTO_INCREMENT,
  `stack_id` int DEFAULT NULL,
  `question` text,
  `answer` text,
  `image` varchar(255) DEFAULT NULL,
  `card_order` int DEFAULT NULL,
  `card_type` varchar(10) NOT NULL DEFAULT 'basic',
  `wrong_answers` text,
  PRIMARY KEY (`card_id`),
  KEY `fk_cards_stack` (`stack_id`),
  CONSTRAINT `fk_cards_stack` FOREIGN KEY (`stack_id`) REFERENCES `card_stack` (`stack_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `card_schedule` (
  `card_id` int NOT NULL,
  `user_id` int NOT NULL,
  `step` tinyint NOT NULL DEFAULT '0',
  `ease` decimal(4,2) NOT NULL DEFAULT '2.50',
  `interval_days` smallint NOT NULL DEFAULT '0',
  `due_on` date NOT NULL,
  `reviews` int NOT NULL DEFAULT '0',
  `lapses` int NOT NULL DEFAULT '0',
  `last_correct` tinyint NOT NULL DEFAULT '0',
  `last_reviewed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`card_id`),
  KEY `card_schedule_due` (`user_id`,`due_on`),
  CONSTRAINT `card_schedule_card_fk` FOREIGN KEY (`card_id`) REFERENCES `card_stack_questions` (`card_id`) ON DELETE CASCADE,
  CONSTRAINT `card_schedule_user_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `password_resets` (
  `token_hash` char(64) NOT NULL,
  `user_id` int NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at` datetime NOT NULL,
  PRIMARY KEY (`token_hash`),
  KEY `password_resets_user` (`user_id`),
  CONSTRAINT `password_resets_user_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `study_sessions` (
  `session_id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `stack_id` int NOT NULL,
  `correct` int NOT NULL,
  `total` int NOT NULL,
  `seconds` int NOT NULL DEFAULT '0',
  `finished_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `kind` varchar(10) NOT NULL DEFAULT 'stack',
  PRIMARY KEY (`session_id`),
  KEY `study_sessions_user_stack` (`user_id`,`stack_id`),
  CONSTRAINT `study_sessions_user_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `user_sessions` (
  `token_hash` char(64) NOT NULL,
  `user_id` int NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at` datetime NOT NULL,
  PRIMARY KEY (`token_hash`),
  KEY `user_sessions_user` (`user_id`),
  KEY `user_sessions_expires` (`expires_at`),
  CONSTRAINT `user_sessions_user_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `stack_saves` (
  `save_id` int NOT NULL AUTO_INCREMENT,
  `stack_id` int NOT NULL,
  `user_id` int NOT NULL,
  `saved_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`save_id`),
  KEY `stack_saves_stack` (`stack_id`, `saved_at`),
  CONSTRAINT `stack_saves_stack_fk` FOREIGN KEY (`stack_id`) REFERENCES `card_stack` (`stack_id`) ON DELETE CASCADE,
  CONSTRAINT `stack_saves_user_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `stack_reports` (
  `stack_id` int NOT NULL,
  `user_id` int NOT NULL,
  `reason` varchar(20) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`stack_id`, `user_id`),
  CONSTRAINT `stack_reports_stack_fk` FOREIGN KEY (`stack_id`) REFERENCES `card_stack` (`stack_id`) ON DELETE CASCADE,
  CONSTRAINT `stack_reports_user_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
