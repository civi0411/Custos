use crate::session::journal::SessionJournal;
use crate::task::SessionStateMachine;
use custos_contracts::SessionStore;
use custos_contracts::{
    DomainError, Session, SessionId, SessionJournalEntry, SessionMode, SessionStatus, TaskId,
    WorkbenchLens,
};
use std::collections::{HashMap, VecDeque};
use std::sync::Arc;
use tokio::sync::RwLock;

const SESSION_CACHE_CAP: usize = 128;
const JOURNAL_CACHE_CAP: usize = 64;

pub struct SessionManager {
    store: Option<Arc<dyn SessionStore>>,
    sessions: Arc<RwLock<HashMap<SessionId, Session>>>,
    session_order: Arc<RwLock<VecDeque<SessionId>>>,
    journals: Arc<RwLock<HashMap<SessionId, SessionJournal>>>,
    journal_order: Arc<RwLock<VecDeque<SessionId>>>,
}

impl Default for SessionManager {
    fn default() -> Self {
        Self::new()
    }
}

impl SessionManager {
    /// Creates an in-memory session manager without durable backing (for testing).
    pub fn new() -> Self {
        Self {
            store: None,
            sessions: Arc::new(RwLock::new(HashMap::new())),
            session_order: Arc::new(RwLock::new(VecDeque::new())),
            journals: Arc::new(RwLock::new(HashMap::new())),
            journal_order: Arc::new(RwLock::new(VecDeque::new())),
        }
    }

    /// Creates a session manager backed by persistent storage (e.g. SQLite).
    pub fn with_store(store: Arc<dyn SessionStore>) -> Self {
        Self {
            store: Some(store),
            sessions: Arc::new(RwLock::new(HashMap::new())),
            session_order: Arc::new(RwLock::new(VecDeque::new())),
            journals: Arc::new(RwLock::new(HashMap::new())),
            journal_order: Arc::new(RwLock::new(VecDeque::new())),
        }
    }

    async fn cache_session_bounded(&self, id: SessionId, session: Session) {
        let mut sess_lock = self.sessions.write().await;
        let mut order = self.session_order.write().await;
        if self.store.is_some() && !sess_lock.contains_key(&id) {
            while sess_lock.len() >= SESSION_CACHE_CAP {
                if let Some(oldest) = order.pop_front() {
                    sess_lock.remove(&oldest);
                } else {
                    break;
                }
            }
        }
        order.retain(|k| k != &id);
        order.push_back(id.clone());
        sess_lock.insert(id, session);
    }

    async fn cache_journal_bounded(&self, id: SessionId, journal: SessionJournal) {
        let mut journ_lock = self.journals.write().await;
        let mut order = self.journal_order.write().await;
        if self.store.is_some() && !journ_lock.contains_key(&id) {
            while journ_lock.len() >= JOURNAL_CACHE_CAP {
                if let Some(oldest) = order.pop_front() {
                    journ_lock.remove(&oldest);
                } else {
                    break;
                }
            }
        }
        order.retain(|k| k != &id);
        order.push_back(id.clone());
        journ_lock.insert(id, journal);
    }

    pub async fn create_session(&self, mode: SessionMode) -> Session {
        let id = SessionId::generate();
        let session = Session::new(id.clone(), mode);
        let journal = SessionJournal::new(id.clone());

        if let Some(ref store) = self.store {
            if let Err(e) = store.save_session(&session).await {
                tracing::error!(session_id = %id, error = %e, "Failed to persist new session to store");
            }
        }

        self.cache_session_bounded(id.clone(), session.clone())
            .await;
        self.cache_journal_bounded(id, journal).await;

        session
    }

    pub async fn ensure_session_with_id(&self, id: SessionId, mode: SessionMode) -> Session {
        if let Some(existing) = self.get_session(&id).await {
            return existing;
        }
        let session = Session::new(id.clone(), mode);
        let journal = SessionJournal::new(id.clone());
        if let Some(ref store) = self.store {
            if let Err(e) = store.save_session(&session).await {
                tracing::error!(session_id = %id, error = %e, "Failed to persist ensured session");
            }
        }
        self.cache_session_bounded(id.clone(), session.clone())
            .await;
        self.cache_journal_bounded(id, journal).await;
        session
    }

    pub async fn get_session(&self, id: &SessionId) -> Option<Session> {
        {
            let lock = self.sessions.read().await;
            if let Some(session) = lock.get(id) {
                return Some(session.clone());
            }
        }

        if let Some(ref store) = self.store {
            if let Ok(Some(session)) = store.get_session(id).await {
                self.cache_session_bounded(id.clone(), session.clone())
                    .await;
                return Some(session);
            }
        }

        None
    }

    pub async fn get_journal(&self, id: &SessionId) -> Option<SessionJournal> {
        {
            let lock = self.journals.read().await;
            if let Some(journal) = lock.get(id) {
                return Some(journal.clone());
            }
        }

        if let Some(ref store) = self.store {
            if let Ok(entries) = store.get_journal(id).await {
                let mut journal = SessionJournal::new(id.clone());
                journal.entries = entries;
                self.cache_journal_bounded(id.clone(), journal.clone())
                    .await;
                return Some(journal);
            }
        }

        None
    }

    pub async fn latest_user_message(&self, id: &SessionId) -> Option<String> {
        {
            let lock = self.journals.read().await;
            if let Some(journal) = lock.get(id) {
                return journal
                    .entries
                    .iter()
                    .rev()
                    .find(|e| e.entry_type == "user_message")
                    .map(|e| e.entry_data.clone());
            }
        }
        if let Some(ref store) = self.store {
            if let Ok(entries) = store.get_journal(id).await {
                let msg = entries
                    .iter()
                    .rev()
                    .find(|e| e.entry_type == "user_message")
                    .map(|e| e.entry_data.clone());
                let mut journal = SessionJournal::new(id.clone());
                journal.entries = entries;
                self.cache_journal_bounded(id.clone(), journal).await;
                return msg;
            }
        }
        None
    }

    pub async fn list_sessions(&self) -> Result<Vec<Session>, DomainError> {
        if let Some(ref store) = self.store {
            store.list_sessions().await
        } else {
            let lock = self.sessions.read().await;
            let mut list: Vec<Session> = lock.values().cloned().collect();
            list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
            Ok(list)
        }
    }

    pub async fn delete_session(&self, id: &SessionId) -> Result<bool, DomainError> {
        let existed_in_memory = {
            let mut sess_lock = self.sessions.write().await;
            sess_lock.remove(id).is_some()
        };
        {
            let mut journ_lock = self.journals.write().await;
            journ_lock.remove(id);
        }

        if let Some(ref store) = self.store {
            return store.delete_session(id).await;
        }

        Ok(existed_in_memory)
    }

    pub async fn append_user_message(
        &self,
        id: &SessionId,
        message: &str,
    ) -> Result<(), DomainError> {
        self.ensure_session_loaded(id).await?;

        let (entry, tool_call_count) = {
            let mut journals = self.journals.write().await;
            let journal = journals.get_mut(id).ok_or_else(|| DomainError::NotFound {
                kind: "Session".into(),
                id: id.to_string(),
            })?;
            journal.append("user_message", message);
            let entry = journal
                .entries
                .last()
                .cloned()
                .ok_or_else(|| DomainError::InvariantViolation("empty journal entry".into()))?;
            (entry, journal.tool_call_count())
        };

        if let Some(ref store) = self.store {
            store.append_journal(&entry).await?;
        }

        // Auto-populate session goal/title from the first user prompt if unset.
        let first_line = message
            .lines()
            .map(str::trim)
            .find(|l| !l.is_empty())
            .map(|l| l.chars().take(56).collect::<String>());
        if let Some(snippet) = first_line {
            let maybe_updated = {
                let mut sess_lock = self.sessions.write().await;
                if let Some(sess) = sess_lock.get_mut(id) {
                    let needs_title = sess
                        .current_goal
                        .as_deref()
                        .map(|g| g.trim().is_empty())
                        .unwrap_or(true);
                    if needs_title {
                        sess.current_goal = Some(snippet);
                        sess.updated_at = chrono::Utc::now().to_rfc3339();
                        Some(sess.clone())
                    } else {
                        None
                    }
                } else {
                    None
                }
            };
            if let (Some(updated), Some(store)) = (maybe_updated, self.store.as_ref()) {
                let _ = store.save_session(&updated).await;
            }
        }

        self.update_promotion_score(id, tool_call_count).await?;
        Ok(())
    }

    pub async fn append_assistant_message(
        &self,
        id: &SessionId,
        message: &str,
    ) -> Result<(), DomainError> {
        self.append_assistant_entry(id, message).await.map(|_| ())
    }

    /// Append an assistant response and return its exact persisted identity.
    pub async fn append_assistant_entry(
        &self,
        id: &SessionId,
        message: &str,
    ) -> Result<SessionJournalEntry, DomainError> {
        self.ensure_session_loaded(id).await?;

        let entry = {
            let mut journ_lock = self.journals.write().await;
            let journal = journ_lock
                .get_mut(id)
                .ok_or_else(|| DomainError::NotFound {
                    kind: "Session".into(),
                    id: id.to_string(),
                })?;
            journal.append("assistant_message", message);
            journal
                .entries
                .last()
                .cloned()
                .ok_or_else(|| DomainError::InvariantViolation("empty journal entry".into()))?
        };

        if let Some(ref store) = self.store {
            store.append_journal(&entry).await?;
        }

        Ok(entry)
    }

    /// Persist that a canonical conversation is visible in an additional lens.
    /// This does not revise its Task, dispatch a worker, or transfer authority.
    pub async fn open_in_lens(
        &self,
        id: &SessionId,
        lens: WorkbenchLens,
    ) -> Result<(), DomainError> {
        self.ensure_session_loaded(id).await?;
        let lens_value = match &lens {
            WorkbenchLens::Assistant => "chat",
            WorkbenchLens::Coding => "code",
            WorkbenchLens::Research => "research",
            WorkbenchLens::Quant => "quant",
            WorkbenchLens::Custom(id) => id.as_str(),
        };

        let mut journals = self.journals.write().await;
        let journal = journals.get_mut(id).ok_or_else(|| DomainError::NotFound {
            kind: "Session".into(),
            id: id.to_string(),
        })?;
        if journal
            .entries
            .iter()
            .any(|entry| entry.entry_type == "workbench_opened" && entry.entry_data == lens_value)
        {
            return Ok(());
        }
        let entry = SessionJournalEntry {
            entry_id: None,
            session_id: id.clone(),
            entry_type: "workbench_opened".into(),
            entry_data: lens_value.into(),
            occurred_at: chrono::Utc::now().to_rfc3339(),
        };
        // Do not update the in-memory projection until the durable write succeeds.
        if let Some(ref store) = self.store {
            store.append_journal(&entry).await?;
        }
        journal.entries.push(entry);
        Ok(())
    }

    pub async fn record_tool_call(
        &self,
        id: &SessionId,
        tool_name: &str,
        payload: &str,
    ) -> Result<(), DomainError> {
        self.ensure_session_loaded(id).await?;

        let (entry, tool_call_count) = {
            let mut journals = self.journals.write().await;
            let journal = journals.get_mut(id).ok_or_else(|| DomainError::NotFound {
                kind: "Session".into(),
                id: id.to_string(),
            })?;
            journal.append("tool_call", format!("{tool_name}:{payload}"));
            let entry = journal
                .entries
                .last()
                .cloned()
                .ok_or_else(|| DomainError::InvariantViolation("empty journal entry".into()))?;
            (entry, journal.tool_call_count())
        };

        if let Some(ref store) = self.store {
            store.append_journal(&entry).await?;
        }

        self.update_promotion_score(id, tool_call_count).await?;
        Ok(())
    }

    pub async fn transition(
        &self,
        id: &SessionId,
        next: SessionStatus,
    ) -> Result<Session, DomainError> {
        self.ensure_session_loaded(id).await?;

        let session = {
            let mut sess_lock = self.sessions.write().await;
            let sess = sess_lock.get_mut(id).ok_or_else(|| DomainError::NotFound {
                kind: "Session".into(),
                id: id.to_string(),
            })?;
            let updated = SessionStateMachine::transition(&sess.status, next)?;
            sess.status = updated;
            sess.updated_at = chrono::Utc::now().to_rfc3339();
            sess.clone()
        };

        if let Some(ref store) = self.store {
            store.save_session(&session).await?;
        }

        Ok(session)
    }

    pub async fn update_session_metadata(
        &self,
        id: &SessionId,
        title: Option<String>,
        status: Option<SessionStatus>,
    ) -> Result<Session, DomainError> {
        self.ensure_session_loaded(id).await?;
        let session = {
            let mut sess_lock = self.sessions.write().await;
            let sess = sess_lock.get_mut(id).ok_or_else(|| DomainError::NotFound {
                kind: "Session".into(),
                id: id.to_string(),
            })?;
            if let Some(t) = title {
                let trimmed = t.trim();
                if !trimmed.is_empty() {
                    sess.current_goal = Some(trimmed.to_string());
                }
            }
            if let Some(next_status) = status {
                sess.status = next_status;
            }
            sess.updated_at = chrono::Utc::now().to_rfc3339();
            sess.clone()
        };
        if let Some(ref store) = self.store {
            store.save_session(&session).await?;
        }
        Ok(session)
    }

    pub async fn attach_to_task(&self, id: &SessionId, task_id: TaskId) -> Result<(), DomainError> {
        self.ensure_session_loaded(id).await?;

        let session = {
            let mut sess_lock = self.sessions.write().await;
            let sess = sess_lock.get_mut(id).ok_or_else(|| DomainError::NotFound {
                kind: "Session".into(),
                id: id.to_string(),
            })?;
            sess.mode = SessionMode::Attached {
                task_id: task_id.clone(),
            };
            sess.attached_to = Some(task_id);
            sess.updated_at = chrono::Utc::now().to_rfc3339();
            sess.clone()
        };

        if let Some(ref store) = self.store {
            store.save_session(&session).await?;
        }

        Ok(())
    }

    pub async fn detach_from_task(&self, id: &SessionId) -> Result<(), DomainError> {
        self.ensure_session_loaded(id).await?;

        let session = {
            let mut sess_lock = self.sessions.write().await;
            let sess = sess_lock.get_mut(id).ok_or_else(|| DomainError::NotFound {
                kind: "Session".into(),
                id: id.to_string(),
            })?;
            sess.mode = SessionMode::Assisted;
            sess.attached_to = None;
            sess.updated_at = chrono::Utc::now().to_rfc3339();
            sess.clone()
        };

        if let Some(ref store) = self.store {
            store.save_session(&session).await?;
        }

        Ok(())
    }

    async fn update_promotion_score(
        &self,
        id: &SessionId,
        tool_call_count: usize,
    ) -> Result<(), DomainError> {
        let session = {
            let mut sessions = self.sessions.write().await;
            if let Some(sess) = sessions.get_mut(id) {
                // Heuristic promotion score: each tool call adds 0.15, max 1.0
                sess.promotion_score = (tool_call_count as f32 * 0.15).min(1.0);
                sess.updated_at = chrono::Utc::now().to_rfc3339();
                Some(sess.clone())
            } else {
                None
            }
        };

        if let (Some(sess), Some(ref store)) = (session, &self.store) {
            store.save_session(&sess).await?;
        }

        Ok(())
    }

    async fn ensure_session_loaded(&self, id: &SessionId) -> Result<(), DomainError> {
        {
            let sessions = self.sessions.read().await;
            let journals = self.journals.read().await;
            if sessions.contains_key(id) && journals.contains_key(id) {
                return Ok(());
            }
        }

        if let Some(ref store) = self.store {
            if let Some(sess) = store.get_session(id).await? {
                let entries = store.get_journal(id).await.unwrap_or_default();
                let mut journal = SessionJournal::new(id.clone());
                journal.entries = entries;

                self.cache_session_bounded(id.clone(), sess).await;
                self.cache_journal_bounded(id.clone(), journal).await;
            }
        }

        Ok(())
    }
}
