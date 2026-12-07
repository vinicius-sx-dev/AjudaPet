-- CreateTable
CREATE TABLE `FechamentoDiario` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `dataLocal` CHAR(10) NOT NULL,
    `revisao` INTEGER NOT NULL,
    `geradoEm` DATETIME(3) NOT NULL,
    `corteEm` DATETIME(3) NOT NULL,
    `resumo` JSON NOT NULL,
    `hash` CHAR(64) NOT NULL,
    `versaoRegra` INTEGER NOT NULL,

    UNIQUE INDEX `FechamentoDiario_dataLocal_revisao_key`(`dataLocal`, `revisao`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `Atendimento_entregueEm_idx` ON `Atendimento`(`entregueEm`);

-- CreateIndex
CREATE INDEX `Divida_createdAt_idx` ON `Divida`(`createdAt`);

-- CreateIndex
CREATE INDEX `Movimentacao_createdAt_idx` ON `Movimentacao`(`createdAt`);

-- CreateIndex
CREATE INDEX `Movimentacao_estornadaEm_idx` ON `Movimentacao`(`estornadaEm`);

-- CreateIndex
CREATE INDEX `AjusteFinanceiro_dividaId_createdAt_idx` ON `AjusteFinanceiro`(`dividaId`, `createdAt`);
