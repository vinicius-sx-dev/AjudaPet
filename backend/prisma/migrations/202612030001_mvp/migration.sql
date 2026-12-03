-- CreateTable
CREATE TABLE `Administrador` (
    `id` INTEGER NOT NULL,
    `login` VARCHAR(191) NOT NULL,
    `senhaHash` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Administrador_login_key`(`login`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Cliente` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `nome` VARCHAR(191) NOT NULL,
    `telefone` VARCHAR(15) NOT NULL,
    `endereco` VARCHAR(500) NOT NULL,
    `observacoes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Animal` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `clienteId` INTEGER NOT NULL,
    `nome` VARCHAR(191) NOT NULL,
    `porte` VARCHAR(191) NOT NULL,
    `raca` VARCHAR(191) NULL,
    `observacoes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Animal_clienteId_idx`(`clienteId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Servico` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `nome` VARCHAR(191) NOT NULL,
    `ativo` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Servico_nome_key`(`nome`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BlocoHorario` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `inicio` DATETIME(3) NOT NULL,
    `fim` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `BlocoHorario_inicio_fim_idx`(`inicio`, `fim`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Atendimento` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `blocoHorarioId` INTEGER NOT NULL,
    `animalId` INTEGER NOT NULL,
    `valorPrevisto` DECIMAL(12, 2) NOT NULL,
    `valorFinal` DECIMAL(12, 2) NULL,
    `modalidadeRetirada` ENUM('PETSHOP', 'PROPRIETARIO') NOT NULL,
    `modalidadeDevolucao` ENUM('PETSHOP', 'PROPRIETARIO') NOT NULL,
    `statusOperacional` ENUM('AGUARDANDO', 'RECEBIDO', 'ENTREGUE') NOT NULL DEFAULT 'AGUARDANDO',
    `observacoes` TEXT NULL,
    `recebidoEm` DATETIME(3) NULL,
    `entregueEm` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Atendimento_animalId_entregueEm_idx`(`animalId`, `entregueEm`),
    INDEX `Atendimento_statusOperacional_recebidoEm_idx`(`statusOperacional`, `recebidoEm`),
    UNIQUE INDEX `Atendimento_blocoHorarioId_animalId_key`(`blocoHorarioId`, `animalId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AtendimentoServico` (
    `atendimentoId` INTEGER NOT NULL,
    `servicoId` INTEGER NOT NULL,
    `nomeServicoSnapshot` VARCHAR(191) NOT NULL,

    INDEX `AtendimentoServico_servicoId_idx`(`servicoId`),
    PRIMARY KEY (`atendimentoId`, `servicoId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Divida` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `atendimentoId` INTEGER NOT NULL,
    `valorOriginal` DECIMAL(12, 2) NOT NULL,
    `valorAtual` DECIMAL(12, 2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Divida_atendimentoId_key`(`atendimentoId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Movimentacao` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `clienteId` INTEGER NOT NULL,
    `tipo` ENUM('PAGAMENTO', 'COMPENSACAO') NOT NULL,
    `valor` DECIMAL(12, 2) NOT NULL,
    `observacoes` TEXT NULL,
    `estornadaEm` DATETIME(3) NULL,
    `referenciaOriginalId` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Movimentacao_referenciaOriginalId_key`(`referenciaOriginalId`),
    INDEX `Movimentacao_clienteId_createdAt_idx`(`clienteId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Abatimento` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `movimentacaoId` INTEGER NOT NULL,
    `dividaId` INTEGER NOT NULL,
    `valor` DECIMAL(12, 2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Abatimento_dividaId_idx`(`dividaId`),
    UNIQUE INDEX `Abatimento_movimentacaoId_dividaId_key`(`movimentacaoId`, `dividaId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Cobranca` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `clienteId` INTEGER NOT NULL,
    `mensagem` TEXT NOT NULL,
    `telefone` VARCHAR(15) NOT NULL,
    `valorTotal` DECIMAL(18, 2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `confirmadaEm` DATETIME(3) NULL,

    INDEX `Cobranca_clienteId_confirmadaEm_idx`(`clienteId`, `confirmadaEm`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CobrancaDivida` (
    `cobrancaId` INTEGER NOT NULL,
    `dividaId` INTEGER NOT NULL,
    `saldoContemplado` DECIMAL(12, 2) NOT NULL,
    `coberturaVigente` DECIMAL(12, 2) NOT NULL,

    INDEX `CobrancaDivida_dividaId_idx`(`dividaId`),
    PRIMARY KEY (`cobrancaId`, `dividaId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AjusteFinanceiro` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `dividaId` INTEGER NULL,
    `movimentacaoId` INTEGER NULL,
    `valorAnterior` DECIMAL(12, 2) NOT NULL,
    `valorPosterior` DECIMAL(12, 2) NOT NULL,
    `motivo` VARCHAR(500) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AjusteFinanceiro_dividaId_idx`(`dividaId`),
    INDEX `AjusteFinanceiro_movimentacaoId_idx`(`movimentacaoId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Operacao` (
    `chave` VARCHAR(80) NOT NULL,
    `assinatura` CHAR(64) NOT NULL,
    `resultado` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`chave`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Animal` ADD CONSTRAINT `Animal_clienteId_fkey` FOREIGN KEY (`clienteId`) REFERENCES `Cliente`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Atendimento` ADD CONSTRAINT `Atendimento_blocoHorarioId_fkey` FOREIGN KEY (`blocoHorarioId`) REFERENCES `BlocoHorario`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Atendimento` ADD CONSTRAINT `Atendimento_animalId_fkey` FOREIGN KEY (`animalId`) REFERENCES `Animal`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AtendimentoServico` ADD CONSTRAINT `AtendimentoServico_atendimentoId_fkey` FOREIGN KEY (`atendimentoId`) REFERENCES `Atendimento`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AtendimentoServico` ADD CONSTRAINT `AtendimentoServico_servicoId_fkey` FOREIGN KEY (`servicoId`) REFERENCES `Servico`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Divida` ADD CONSTRAINT `Divida_atendimentoId_fkey` FOREIGN KEY (`atendimentoId`) REFERENCES `Atendimento`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Movimentacao` ADD CONSTRAINT `Movimentacao_clienteId_fkey` FOREIGN KEY (`clienteId`) REFERENCES `Cliente`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Movimentacao` ADD CONSTRAINT `Movimentacao_referenciaOriginalId_fkey` FOREIGN KEY (`referenciaOriginalId`) REFERENCES `Movimentacao`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Abatimento` ADD CONSTRAINT `Abatimento_movimentacaoId_fkey` FOREIGN KEY (`movimentacaoId`) REFERENCES `Movimentacao`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Abatimento` ADD CONSTRAINT `Abatimento_dividaId_fkey` FOREIGN KEY (`dividaId`) REFERENCES `Divida`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Cobranca` ADD CONSTRAINT `Cobranca_clienteId_fkey` FOREIGN KEY (`clienteId`) REFERENCES `Cliente`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CobrancaDivida` ADD CONSTRAINT `CobrancaDivida_cobrancaId_fkey` FOREIGN KEY (`cobrancaId`) REFERENCES `Cobranca`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CobrancaDivida` ADD CONSTRAINT `CobrancaDivida_dividaId_fkey` FOREIGN KEY (`dividaId`) REFERENCES `Divida`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AjusteFinanceiro` ADD CONSTRAINT `AjusteFinanceiro_dividaId_fkey` FOREIGN KEY (`dividaId`) REFERENCES `Divida`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AjusteFinanceiro` ADD CONSTRAINT `AjusteFinanceiro_movimentacaoId_fkey` FOREIGN KEY (`movimentacaoId`) REFERENCES `Movimentacao`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
