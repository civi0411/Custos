use super::PersonaRepository;
use chrono::Utc;
use custos_contracts::oi::{
    ActsForTrustPolicy, AgentPersonaProfile, AutonomyLevel, BotAvatarSpec, MemoryScopeId,
    PersonaRoleTier, WhoCanAskPolicy,
};
use custos_contracts::{DomainError, WorkbenchId};
use rusqlite::{params, OptionalExtension};

impl PersonaRepository {
    pub fn get_persona_sync(
        &self,
        persona_id: &str,
    ) -> Result<Option<AgentPersonaProfile>, DomainError> {
        let conn = self.db.reader()?;
        let row = conn
            .query_row(
                "SELECT id, name, role, default_workbench, memory_scope,
                        allowed_triggers_json, acts_for_policy_json, sovereign_instructions,
                        look_around_job_id, max_up_next_items, enabled,
                        role_tier, autonomy_level, avatar_json, default_topology,
                        preferred_model, preferred_account_id, preferred_effort
                 FROM personas WHERE id = ?1",
                params![persona_id],
                decode_persona_row,
            )
            .optional()
            .map_err(|e| DomainError::Validation(format!("Failed to query persona: {e}")))?;
        row.transpose()
    }

    pub fn list_personas_sync(&self) -> Result<Vec<AgentPersonaProfile>, DomainError> {
        let conn = self.db.reader()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, role, default_workbench, memory_scope,
                        allowed_triggers_json, acts_for_policy_json, sovereign_instructions,
                        look_around_job_id, max_up_next_items, enabled,
                        role_tier, autonomy_level, avatar_json, default_topology,
                        preferred_model, preferred_account_id, preferred_effort
                 FROM personas
                 ORDER BY CASE WHEN role_tier = 'boss' THEN 0 ELSE 1 END, name ASC",
            )
            .map_err(|e| {
                DomainError::Validation(format!("Failed to prepare personas list: {e}"))
            })?;
        let rows = stmt
            .query_map([], decode_persona_row)
            .map_err(|e| DomainError::Validation(format!("Failed to list personas: {e}")))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| DomainError::Validation(e.to_string()))??);
        }
        Ok(out)
    }

    pub fn upsert_persona_sync(&self, profile: &AgentPersonaProfile) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let now = Utc::now().to_rfc3339();
        let triggers_json = serde_json::to_string(&profile.allowed_triggers)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let acts_for_json = serde_json::to_string(&profile.acts_for)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let avatar_json = profile
            .avatar
            .as_ref()
            .map(serde_json::to_string)
            .transpose()
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        conn.execute(
            "INSERT INTO personas
             (id, name, role, default_workbench, memory_scope, allowed_triggers_json,
              acts_for_policy_json, sovereign_instructions, look_around_job_id,
              max_up_next_items, enabled, role_tier, autonomy_level, avatar_json,
              default_topology, preferred_model, preferred_account_id, preferred_effort,
              created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?19)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               role = excluded.role,
               default_workbench = excluded.default_workbench,
               memory_scope = excluded.memory_scope,
               allowed_triggers_json = excluded.allowed_triggers_json,
               acts_for_policy_json = excluded.acts_for_policy_json,
               sovereign_instructions = excluded.sovereign_instructions,
               look_around_job_id = excluded.look_around_job_id,
               max_up_next_items = excluded.max_up_next_items,
               enabled = excluded.enabled,
               role_tier = excluded.role_tier,
               autonomy_level = excluded.autonomy_level,
               avatar_json = excluded.avatar_json,
               default_topology = excluded.default_topology,
               preferred_model = excluded.preferred_model,
               preferred_account_id = excluded.preferred_account_id,
               preferred_effort = excluded.preferred_effort,
               updated_at = excluded.updated_at",
            params![
                &profile.id,
                &profile.name,
                &profile.role,
                profile.default_workbench.as_str(),
                profile.memory_scope.as_str(),
                &triggers_json,
                &acts_for_json,
                &profile.sovereign_instructions,
                profile.look_around_job_id.as_deref(),
                i64::from(profile.max_up_next_items),
                i32::from(profile.enabled),
                profile.role_tier.as_str(),
                profile.autonomy_level.as_str(),
                avatar_json.as_deref(),
                &profile.default_topology,
                profile.preferred_model.as_deref().filter(|s| !s.trim().is_empty()),
                profile.preferred_account_id.as_deref().filter(|s| !s.trim().is_empty()),
                profile.preferred_effort.as_deref().filter(|s| !s.trim().is_empty()),
                &now,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed to upsert persona: {e}")))?;
        Ok(())
    }

    pub fn set_persona_enabled_sync(
        &self,
        persona_id: &str,
        enabled: bool,
    ) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let now = Utc::now().to_rfc3339();
        let updated = conn
            .execute(
                "UPDATE personas SET enabled = ?1, updated_at = ?2 WHERE id = ?3",
                params![i32::from(enabled), &now, persona_id],
            )
            .map_err(|e| DomainError::Validation(format!("Failed to update persona: {e}")))?;
        if updated == 0 {
            return Err(DomainError::NotFound {
                kind: "persona".into(),
                id: persona_id.to_string(),
            });
        }
        Ok(())
    }

    pub fn delete_persona_sync(&self, persona_id: &str) -> Result<bool, DomainError> {
        let conn = self.db.lock()?;
        let rows = conn
            .execute("DELETE FROM personas WHERE id = ?1", params![persona_id])
            .map_err(|e| DomainError::Validation(format!("Failed to delete persona: {e}")))?;
        Ok(rows > 0)
    }
}

fn decode_persona_row(
    row: &rusqlite::Row<'_>,
) -> rusqlite::Result<Result<AgentPersonaProfile, DomainError>> {
    let id: String = row.get(0)?;
    let name: String = row.get(1)?;
    let role: String = row.get(2)?;
    let workbench: String = row.get(3)?;
    let memory_scope: String = row.get(4)?;
    let triggers_raw: String = row.get(5)?;
    let acts_for_raw: String = row.get(6)?;
    let sovereign_instructions: String = row.get(7)?;
    let look_around_job_id: Option<String> = row.get(8)?;
    let max_up_next_items: i64 = row.get(9)?;
    let enabled: i32 = row.get(10)?;
    let role_tier_raw: String = row.get(11).unwrap_or_else(|_| "specialist".to_string());
    let autonomy_raw: String = row.get(12).unwrap_or_else(|_| "l4_approver".to_string());
    let avatar_raw: Option<String> = row.get(13).unwrap_or(None);
    let default_topology: String = row
        .get(14)
        .unwrap_or_else(|_| "t1_single_worker".to_string());
    let preferred_model: Option<String> = row.get(15).unwrap_or(None);
    let preferred_account_id: Option<String> = row.get(16).unwrap_or(None);
    let preferred_effort: Option<String> = row.get(17).unwrap_or(None);

    Ok((|| {
        let allowed_triggers: WhoCanAskPolicy = serde_json::from_str(&triggers_raw)
            .map_err(|e| DomainError::Validation(format!("Invalid triggers json: {e}")))?;
        let acts_for: ActsForTrustPolicy = serde_json::from_str(&acts_for_raw)
            .map_err(|e| DomainError::Validation(format!("Invalid acts_for json: {e}")))?;
        let avatar: Option<BotAvatarSpec> = avatar_raw
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .map(serde_json::from_str)
            .transpose()
            .map_err(|e| DomainError::Validation(format!("Invalid avatar json: {e}")))?;
        Ok(AgentPersonaProfile {
            id,
            name,
            role,
            role_tier: PersonaRoleTier::from_str_lossy(&role_tier_raw),
            autonomy_level: AutonomyLevel::from_str_lossy(&autonomy_raw),
            avatar,
            default_topology,
            default_workbench: WorkbenchId::new(workbench),
            memory_scope: MemoryScopeId::new(memory_scope),
            allowed_triggers,
            acts_for,
            sovereign_instructions,
            look_around_job_id,
            preferred_model: preferred_model.filter(|s| !s.trim().is_empty()),
            preferred_account_id: preferred_account_id.filter(|s| !s.trim().is_empty()),
            preferred_effort: preferred_effort.filter(|s| !s.trim().is_empty()),
            max_up_next_items: u8::try_from(max_up_next_items.clamp(0, 50)).unwrap_or(5),
            enabled: enabled != 0,
        })
    })())
}
