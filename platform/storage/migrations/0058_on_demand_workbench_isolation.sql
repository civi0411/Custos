-- migrations/0058_on_demand_workbench_isolation.sql
-- Unlocks specialist workbenches ('coding', 'research', 'quant') from legacy 'builtin' / failed states.
-- Explicitly disabled legacy entries transition to 'disabled'; unused legacy builtin/failed placeholders
-- without installed artifacts are pruned so uninstalled workbenches start cleanly at 0 Disk / 0 RAM.

UPDATE package_inventory
SET state = 'disabled',
    version = CASE WHEN version = 'builtin' THEN '0.1.0' ELSE version END,
    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')
WHERE component_id IN ('coding', 'research', 'quant')
  AND state = 'builtin'
  AND enabled_in_profile = '0';

DELETE FROM package_inventory
WHERE component_id IN ('coding', 'research', 'quant')
  AND state IN ('builtin', 'failed')
  AND (installed_path IS NULL OR installed_path = '');
