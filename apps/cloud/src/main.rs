use custos_cloud::http_ws::{handle_http_or_ws, RelaySpliceHub};
use custos_cloud::policy::{CloudConfig, CloudRole};
use custos_cloud::{
    push::{EnvConfiguredPushAdapter, PushDeviceRegistry},
    CloudRuntime,
};
use std::sync::Arc;
use tokio::net::TcpListener;

fn parse_role_from_args() -> CloudRole {
    let args: Vec<String> = std::env::args().collect();
    if let Some(pos) = args.iter().position(|a| a == "--role") {
        if let Some(raw) = args.get(pos + 1) {
            return CloudRole::parse(raw).unwrap_or_else(|e| {
                eprintln!("{e}");
                std::process::exit(2);
            });
        }
    }
    std::env::var("CUSTOS_CLOUD_ROLE")
        .ok()
        .and_then(|r| CloudRole::parse(&r).ok())
        .unwrap_or(CloudRole::All)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let bind_addr = std::env::var("CUSTOS_CLOUD_BIND")
        .or_else(|_| std::env::var("CUSTOS_RELAY_BIND"))
        .unwrap_or_else(|_| "127.0.0.1:7878".into());
    let role = parse_role_from_args();
    let listener = TcpListener::bind(&bind_addr).await?;
    let push_devices = Arc::new(PushDeviceRegistry::default());
    let push_adapter = Arc::new(EnvConfiguredPushAdapter::from_env(push_devices.clone()));
    let runtime = Arc::new(CloudRuntime::with_push_devices(
        CloudConfig {
            role,
            bind_addr: bind_addr.clone(),
        },
        push_adapter,
        push_devices,
    ));
    let hub = Arc::new(RelaySpliceHub::default());
    println!("custos-cloud ({role:?}) listening on {bind_addr}");

    while let Ok((socket, _peer)) = listener.accept().await {
        let rt = runtime.clone();
        let hub = hub.clone();
        tokio::spawn(async move {
            let mut peek_buf = [0u8; 4];
            if let Ok(n) = socket.peek(&mut peek_buf).await {
                if n >= 3
                    && (peek_buf.starts_with(b"GET")
                        || peek_buf.starts_with(b"POS")
                        || peek_buf.starts_with(b"PUT")
                        || peek_buf.starts_with(b"OPT"))
                {
                    let _ = handle_http_or_ws(socket, rt, hub).await;
                }
            }
        });
    }
    Ok(())
}
