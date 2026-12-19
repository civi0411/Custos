use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;

const MAX_VAULT_BYTES: usize = 64 * 1024 * 1024;

#[derive(Clone, Debug)]
pub struct StoredBundle {
    pub ciphertext: Vec<u8>,
    pub signer_pk_hex: String,
    pub stored_at_ms: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MailboxItem {
    pub grant_id: String,
    pub recipient_key_id: String,
    pub sender_pk_hex: String,
    pub bundle_hash: String,
    pub sealed_grant_b64: String,
    pub grant_sig_ed25519: String,
    pub expires_at_ms: i64,
}

#[derive(Default)]
pub struct RelayVaultStore {
    bundles: Mutex<HashMap<String, StoredBundle>>,
    mailboxes: Mutex<HashMap<String, Vec<MailboxItem>>>,
    total_bytes: Mutex<usize>,
}

impl RelayVaultStore {
    pub fn put_bundle(
        &self,
        hash_hex: String,
        ciphertext: Vec<u8>,
        signer_pk_hex: String,
        now_ms: i64,
    ) -> Result<usize, String> {
        let len = ciphertext.len();
        let mut total = self
            .total_bytes
            .lock()
            .map_err(|_| "lock poisoned".to_string())?;
        let mut map = self
            .bundles
            .lock()
            .map_err(|_| "lock poisoned".to_string())?;
        if let Some(prev) = map.get(&hash_hex) {
            *total = total.saturating_sub(prev.ciphertext.len());
        }
        if *total + len > MAX_VAULT_BYTES {
            return Err("Relay vault capacity exceeded (64 MiB)".to_string());
        }
        *total += len;
        map.insert(
            hash_hex,
            StoredBundle {
                ciphertext,
                signer_pk_hex,
                stored_at_ms: now_ms,
            },
        );
        Ok(len)
    }

    pub fn get_bundle(&self, hash_hex: &str) -> Option<StoredBundle> {
        self.bundles.lock().ok()?.get(hash_hex).cloned()
    }

    pub fn post_mailbox_item(&self, item: MailboxItem, now_ms: i64) -> Result<(), String> {
        if item.expires_at_ms <= now_ms {
            return Err("Grant already expired".to_string());
        }
        let mut boxes = self
            .mailboxes
            .lock()
            .map_err(|_| "lock poisoned".to_string())?;
        let list = boxes.entry(item.recipient_key_id.clone()).or_default();
        list.retain(|existing| existing.expires_at_ms > now_ms);
        list.push(item);
        Ok(())
    }

    pub fn get_mailbox_items(&self, recipient_key_id: &str, now_ms: i64) -> Vec<MailboxItem> {
        let Ok(mut boxes) = self.mailboxes.lock() else {
            return Vec::new();
        };
        let Some(list) = boxes.get_mut(recipient_key_id) else {
            return Vec::new();
        };
        list.retain(|item| item.expires_at_ms > now_ms);
        list.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vault_stores_ciphertext_and_evicts_expired_grants() {
        let vault = RelayVaultStore::default();
        let len = vault
            .put_bundle("abc".into(), vec![1, 2, 3, 4], "pk1".into(), 1000)
            .unwrap();
        assert_eq!(len, 4);
        assert_eq!(
            vault.get_bundle("abc").unwrap().ciphertext,
            vec![1, 2, 3, 4]
        );

        let expired = MailboxItem {
            grant_id: "g1".into(),
            recipient_key_id: "rk1".into(),
            sender_pk_hex: "sp".into(),
            bundle_hash: "abc".into(),
            sealed_grant_b64: "YQ==".into(),
            grant_sig_ed25519: "sig".into(),
            expires_at_ms: 500,
        };
        assert!(vault.post_mailbox_item(expired, 1000).is_err());

        let active = MailboxItem {
            grant_id: "g2".into(),
            recipient_key_id: "rk1".into(),
            sender_pk_hex: "sp".into(),
            bundle_hash: "abc".into(),
            sealed_grant_b64: "YQ==".into(),
            grant_sig_ed25519: "sig".into(),
            expires_at_ms: 2000,
        };
        vault.post_mailbox_item(active, 1000).unwrap();
        assert_eq!(vault.get_mailbox_items("rk1", 1500).len(), 1);
        assert_eq!(vault.get_mailbox_items("rk1", 2500).len(), 0);
    }
}
