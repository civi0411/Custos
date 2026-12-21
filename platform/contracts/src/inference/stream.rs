//! Runtime-neutral asynchronous event receiver used by provider contracts.

use futures::channel::mpsc;
use futures::StreamExt;

/// Bounded receiver for provider events without coupling the contracts crate to an async runtime.
pub struct EventReceiver<T>(mpsc::Receiver<T>);

impl<T> EventReceiver<T> {
    pub fn from_receiver(receiver: mpsc::Receiver<T>) -> Self {
        Self(receiver)
    }

    pub async fn recv(&mut self) -> Option<T> {
        self.0.next().await
    }
}
