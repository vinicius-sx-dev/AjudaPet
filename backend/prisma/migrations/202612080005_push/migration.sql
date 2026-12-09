CREATE TABLE `DispositivoPush` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `instalacao` VARCHAR(36) NOT NULL,
  `token` VARCHAR(128) NOT NULL,
  `plataforma` VARCHAR(7) NOT NULL,
  `ativo` BOOLEAN NOT NULL DEFAULT true,
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `DispositivoPush_instalacao_key` (`instalacao`),
  UNIQUE INDEX `DispositivoPush_token_key` (`token`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `EnvioInadimplencia` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `dispositivoId` INTEGER NOT NULL,
  `dataLocal` DATE NOT NULL,
  `estado` VARCHAR(16) NOT NULL,
  `tentativas` INTEGER NOT NULL DEFAULT 0,
  `proxima` DATETIME(3) NOT NULL,
  `ticket` VARCHAR(128) NULL,
  UNIQUE INDEX `EnvioInadimplencia_dispositivoId_dataLocal_key` (`dispositivoId`, `dataLocal`),
  INDEX `EnvioInadimplencia_estado_proxima_idx` (`estado`, `proxima`),
  PRIMARY KEY (`id`),
  CONSTRAINT `EnvioInadimplencia_dispositivoId_fkey` FOREIGN KEY (`dispositivoId`) REFERENCES `DispositivoPush`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
