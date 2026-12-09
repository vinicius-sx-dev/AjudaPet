ALTER TABLE `Divida`
  ADD COLUMN `vencimento` DATE NULL,
  ADD COLUMN `politicaVencimento` VARCHAR(32) NULL,
  ADD INDEX `Divida_vencimento_id_idx` (`vencimento`, `id`);
