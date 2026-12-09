CREATE TABLE `RotaTransporte` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `tipo` VARCHAR(8) NOT NULL,
  `blocoId` INTEGER NULL,
  `status` ENUM('ATIVA', 'CONCLUIDA', 'CANCELADA') NOT NULL,
  `revisao` INTEGER NOT NULL DEFAULT 1,
  `plano` JSON NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `encerradaEm` DATETIME(3) NULL,
  INDEX `RotaTransporte_status_id_idx` (`status`, `id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
