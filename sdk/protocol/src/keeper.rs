//! Byte-offset ACK stream keeper wire protocol (`custos-worker keep`), modeled on `orx-keep`.

use serde::{Deserialize, Serialize};
use std::io::{self, Read, Write};

pub const KEEPER_PROTOCOL: u32 = 1;
pub const MAX_KEEPER_FRAME: usize = 16 << 20;

pub const KEEPER_LOCK_FILE: &str = "keeper.lock";
pub const KEEPER_ENDPOINT_FILE: &str = "endpoint.json";
pub const KEEPER_EXIT_FILE: &str = "exit.json";
pub const KEEPER_SPEC_FILE: &str = "spec.json";

pub mod frame_kind {
    pub const HELLO: u8 = 0x01;
    pub const INPUT: u8 = 0x02;
    pub const ACK: u8 = 0x03;
    pub const CONTROL: u8 = 0x04;
    pub const WELCOME: u8 = 0x81;
    pub const OUTPUT: u8 = 0x82;
    pub const EXIT: u8 = 0x83;
    pub const REFUSED: u8 = 0x84;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum KeeperRetain {
    Unacked { limit: u64 },
    Tail { bytes: u64 },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeeperSpec {
    pub protocol: u32,
    pub token: String,
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    pub retain: KeeperRetain,
    pub orphan_seconds: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeeperEndpoint {
    pub protocol: u32,
    pub port: u16,
    pub token: String,
    pub keeper_pid: u32,
    pub child_pid: u32,
    #[serde(default)]
    pub process_start_time: Option<i64>,
    #[serde(default)]
    pub uds_path: Option<String>,
}

/// Validates macOS/BSD `sun_path` `< 104` byte limit before binding a Unix domain socket.
pub fn validate_uds_path_len(path: &std::path::Path) -> Result<(), String> {
    let len = path.to_string_lossy().len();
    if len >= 104 {
        return Err(format!(
            "UDS path length {len} >= 104 bytes: {}",
            path.display()
        ));
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeeperExit {
    pub code: Option<i32>,
    pub finished_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeeperHello {
    pub protocol: u32,
    pub token: String,
    pub from: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeeperWelcome {
    pub protocol: u32,
    pub child_pid: u32,
    pub start: u64,
    pub next: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum KeeperControl {
    CloseStdin,
    Stop,
}

pub fn write_keeper_frame(writer: &mut impl Write, kind: u8, body: &[u8]) -> io::Result<()> {
    let len = u32::try_from(body.len() + 1)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "keeper frame too large"))?;
    let mut frame = Vec::with_capacity(body.len() + 5);
    frame.extend_from_slice(&len.to_le_bytes());
    frame.push(kind);
    frame.extend_from_slice(body);
    writer.write_all(&frame)?;
    writer.flush()
}

pub fn read_keeper_frame(reader: &mut impl Read) -> io::Result<(u8, Vec<u8>)> {
    let mut len_buf = [0u8; 4];
    reader.read_exact(&mut len_buf)?;
    let len = u32::from_le_bytes(len_buf) as usize;
    if len == 0 || len > MAX_KEEPER_FRAME {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("invalid keeper frame length {len}"),
        ));
    }
    let mut buf = vec![0u8; len];
    reader.read_exact(&mut buf)?;
    let kind = buf[0];
    Ok((kind, buf[1..].to_vec()))
}

/// Synchronous loopback client for attaching to a running `custos-worker keep` process.
pub struct KeeperClient {
    stream: std::net::TcpStream,
    pub welcome: KeeperWelcome,
}

impl KeeperClient {
    pub fn attach(endpoint: &KeeperEndpoint, from_offset: u64) -> io::Result<Self> {
        let mut stream = std::net::TcpStream::connect(("127.0.0.1", endpoint.port))?;
        let hello = KeeperHello {
            protocol: KEEPER_PROTOCOL,
            token: endpoint.token.clone(),
            from: from_offset,
        };
        let hello_bytes = serde_json::to_vec(&hello)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        write_keeper_frame(&mut stream, frame_kind::HELLO, &hello_bytes)?;
        let (kind, body) = read_keeper_frame(&mut stream)?;
        if kind == frame_kind::REFUSED {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                String::from_utf8_lossy(&body).to_string(),
            ));
        }
        if kind != frame_kind::WELCOME {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("unexpected keeper greeting frame {kind:#x}"),
            ));
        }
        let welcome: KeeperWelcome = serde_json::from_slice(&body)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        Ok(Self { stream, welcome })
    }

    pub fn ack(&mut self, offset: u64) -> io::Result<()> {
        let body = serde_json::to_vec(&offset)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        write_keeper_frame(&mut self.stream, frame_kind::ACK, &body)
    }

    pub fn read_next(&mut self) -> io::Result<(u8, Vec<u8>)> {
        read_keeper_frame(&mut self.stream)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeper_frame_roundtrip() {
        let hello = KeeperHello {
            protocol: KEEPER_PROTOCOL,
            token: "tok_1".into(),
            from: 128,
        };
        let mut wire = Vec::new();
        write_keeper_frame(
            &mut wire,
            frame_kind::HELLO,
            &serde_json::to_vec(&hello).unwrap(),
        )
        .unwrap();
        let (kind, body) = read_keeper_frame(&mut wire.as_slice()).unwrap();
        assert_eq!(kind, frame_kind::HELLO);
        let decoded: KeeperHello = serde_json::from_slice(&body).unwrap();
        assert_eq!(decoded, hello);
    }

    #[test]
    fn keeper_client_attaches_and_receives_welcome_and_output_over_tcp() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            let (mut sock, _) = listener.accept().unwrap();
            let (kind, _) = read_keeper_frame(&mut sock).unwrap();
            assert_eq!(kind, frame_kind::HELLO);
            let w = KeeperWelcome {
                protocol: KEEPER_PROTOCOL,
                child_pid: 4242,
                start: 10,
                next: 15,
            };
            write_keeper_frame(
                &mut sock,
                frame_kind::WELCOME,
                &serde_json::to_vec(&w).unwrap(),
            )
            .unwrap();
            write_keeper_frame(&mut sock, frame_kind::OUTPUT, b"hello").unwrap();
            let (ack_k, ack_b) = read_keeper_frame(&mut sock).unwrap();
            assert_eq!(ack_k, frame_kind::ACK);
            assert_eq!(serde_json::from_slice::<u64>(&ack_b).unwrap(), 15);
        });

        let ep = KeeperEndpoint {
            protocol: KEEPER_PROTOCOL,
            port,
            token: "tok_tcp".into(),
            keeper_pid: 1,
            child_pid: 4242,
            process_start_time: Some(1700000000),
            uds_path: None,
        };
        assert!(validate_uds_path_len(std::path::Path::new("/tmp/ck-1.sock")).is_ok());
        assert!(validate_uds_path_len(std::path::Path::new(&format!(
            "/tmp/{}.sock",
            "a".repeat(100)
        )))
        .is_err());
        let mut client = KeeperClient::attach(&ep, 10).unwrap();
        assert_eq!(client.welcome.next, 15);
        let (k, data) = client.read_next().unwrap();
        assert_eq!(k, frame_kind::OUTPUT);
        assert_eq!(data, b"hello");
        client.ack(15).unwrap();
        handle.join().unwrap();
    }
}
