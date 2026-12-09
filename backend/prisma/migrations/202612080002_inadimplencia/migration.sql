CREATE TABLE `AlertaInadimplencia` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `dividaId` INTEGER NOT NULL,
  `marco` INTEGER NOT NULL,
  `episodio` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `lidaEm` DATETIME(3) NULL,
  `resolvidaEm` DATETIME(3) NULL,
  UNIQUE INDEX `AlertaInadimplencia_dividaId_marco_episodio_key` (`dividaId`, `marco`, `episodio`),
  INDEX `AlertaInadimplencia_lidaEm_resolvidaEm_id_idx` (`lidaEm`, `resolvidaEm`, `id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `AlertaInadimplencia_dividaId_fkey` FOREIGN KEY (`dividaId`) REFERENCES `Divida`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `RelatorioInadimplencia` (
  `dataLocal` DATE NOT NULL,
  `versaoPolitica` VARCHAR(32) NOT NULL,
  `corte` DATETIME(3) NOT NULL,
  `resumo` JSON NOT NULL,
  PRIMARY KEY (`dataLocal`, `versaoPolitica`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
