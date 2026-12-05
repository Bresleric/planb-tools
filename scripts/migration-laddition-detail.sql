-- ============================================================================
-- Migration : date du dernier detail recu de la caisse L Addition (05/12/2026)
-- Idempotent. Contexte : la caisse de Freddy n envoie plus que les totaux
-- depuis le 04/12/2026 (photo sans bloc detail). La synchro laddition-live
-- garde desormais le dernier detail connu du service au lieu du vide, et
-- note ici l heure de la photo qui l a fourni. Pilotage affiche
-- "Detail arrete a HH:MM" quand ce detail est plus vieux que la caisse.
-- ============================================================================
ALTER TABLE laddition_live ADD COLUMN IF NOT EXISTS detail_le timestamptz;
COMMENT ON COLUMN laddition_live.detail_le IS 'Heure de la derniere photo caisse contenant le detail (serveurs, salles, produits, stock). NULL = aucun detail recu pour ce service.';

-- Verification
SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'laddition_live' AND column_name = 'detail_le';
