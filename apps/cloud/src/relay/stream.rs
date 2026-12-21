use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct OpaqueStreamEvent {
    pub seq: u64,
    pub envelope_b64: String,
}

#[derive(Default)]
pub struct RelayEventStream {
    streams: Mutex<HashMap<String, Vec<OpaqueStreamEvent>>>,
}

impl RelayEventStream {
    pub fn push_event(&self, stream_id: &str, envelope_b64: String) -> Result<u64, String> {
        let mut guard = self
            .streams
            .lock()
            .map_err(|_| "lock poisoned".to_string())?;
        let list = guard.entry(stream_id.to_string()).or_default();
        let seq = list.last().map_or(1, |ev| ev.seq + 1);
        if list.len() >= 256 {
            list.remove(0);
        }
        list.push(OpaqueStreamEvent { seq, envelope_b64 });
        Ok(seq)
    }

    pub fn list_since(&self, stream_id: &str, after_seq: u64) -> Vec<OpaqueStreamEvent> {
        let Ok(guard) = self.streams.lock() else {
            return Vec::new();
        };
        guard
            .get(stream_id)
            .map(|list| {
                list.iter()
                    .filter(|ev| ev.seq > after_seq)
                    .cloned()
                    .collect()
            })
            .unwrap_or_default()
    }
}
