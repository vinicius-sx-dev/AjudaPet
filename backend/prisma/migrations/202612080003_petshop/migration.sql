CREATE TABLE `ConfiguracaoPetshop` (
  `id` INTEGER NOT NULL,
  `endereco` JSON NOT NULL,
  `placeId` VARCHAR(300) NOT NULL,
  `revisao` INTEGER NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
