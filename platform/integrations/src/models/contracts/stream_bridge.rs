use custos_contracts::inference::EventReceiver;
use futures::{channel::mpsc, SinkExt};

/// Adapts runtime-owned Tokio streams to the runtime-neutral provider contract.
pub(crate) fn from_tokio<T: Send + 'static>(
    mut receiver: tokio::sync::mpsc::Receiver<T>,
) -> EventReceiver<T> {
    let (mut sender, receiver_out) = mpsc::channel(16);
    tokio::spawn(async move {
        while let Some(event) = receiver.recv().await {
            if sender.send(event).await.is_err() {
                break;
            }
        }
    });
    EventReceiver::from_receiver(receiver_out)
}
