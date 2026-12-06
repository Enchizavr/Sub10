use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::RwLock;

#[derive(Clone)]
pub struct MediaServer {
    port: u16,
    token: String,
    files: Arc<RwLock<HashMap<String, PathBuf>>>,
}

impl MediaServer {
    pub async fn start() -> Result<Self, String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind local media server: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read media server port: {e}"))?
            .port();
        let token = uuid::Uuid::new_v4().to_string();
        let files: Arc<RwLock<HashMap<String, PathBuf>>> = Arc::new(RwLock::new(HashMap::new()));

        let files_clone = Arc::clone(&files);
        let token_clone = token.clone();
        tokio::spawn(async move {
            loop {
                match listener.accept().await {
                    Ok((stream, _)) => {
                        let files_ref = Arc::clone(&files_clone);
                        let tok = token_clone.clone();
                        tokio::spawn(async move {
                            let _ = handle_connection(stream, files_ref, &tok).await;
                        });
                    }
                    Err(_) => break,
                }
            }
        });

        Ok(Self { port, token, files })
    }

    pub async fn register_file(&self, path: PathBuf) -> String {
        let id = uuid::Uuid::new_v4().to_string();
        let mut guard = self.files.write().await;
        if guard.len() > 256 {
            guard.clear();
        }
        guard.insert(id.clone(), path);
        format!("http://127.0.0.1:{}/media/{}?token={}", self.port, id, self.token)
    }
}

fn content_type_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp4") | Some("m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mov") => "video/quicktime",
        Some("mkv") => "video/x-matroska",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("png") => "image/png",
        _ => "application/octet-stream",
    }
}

fn parse_range_header(header: &str, total_len: u64) -> Option<(u64, u64)> {
    let val = header.trim().strip_prefix("bytes=")?;
    let first_part = val.split(',').next()?.trim();
    let (start_str, end_str) = first_part.split_once('-')?;
    if total_len == 0 {
        return None;
    }
    if start_str.is_empty() {
        let suffix: u64 = end_str.parse().ok()?;
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }
    let start: u64 = start_str.parse().ok()?;
    let end: u64 = if end_str.is_empty() {
        total_len - 1
    } else {
        end_str.parse::<u64>().ok()?.min(total_len - 1)
    };
    if start > end || start >= total_len {
        return None;
    }
    Some((start, end))
}

async fn write_simple_response(
    stream: &mut TcpStream,
    status: &str,
    body: &str,
) -> Result<(), std::io::Error> {
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(resp.as_bytes()).await
}

async fn handle_connection(
    mut stream: TcpStream,
    files: Arc<RwLock<HashMap<String, PathBuf>>>,
    expected_token: &str,
) -> Result<(), std::io::Error> {
    let mut buf = vec![0u8; 8192];
    let n = stream.read(&mut buf).await?;
    if n == 0 {
        return Ok(());
    }
    let req_str = String::from_utf8_lossy(&buf[..n]);
    let mut lines = req_str.lines();
    let request_line = match lines.next() {
        Some(l) => l,
        None => return Ok(()),
    };

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");

    if method == "OPTIONS" {
        let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range\r\nConnection: close\r\n\r\n";
        stream.write_all(resp.as_bytes()).await?;
        return Ok(());
    }

    if method != "GET" && method != "HEAD" {
        return write_simple_response(&mut stream, "405 Method Not Allowed", "Method Not Allowed").await;
    }

    let (path_part, query_part) = target.split_once('?').unwrap_or((target, ""));
    let token_ok = query_part
        .split('&')
        .filter_map(|kv| kv.split_once('='))
        .any(|(k, v)| k == "token" && v == expected_token);

    if !token_ok {
        return write_simple_response(&mut stream, "403 Forbidden", "Forbidden").await;
    }

    let id = match path_part.strip_prefix("/media/") {
        Some(id) if !id.is_empty() => id,
        _ => return write_simple_response(&mut stream, "404 Not Found", "Not Found").await,
    };

    let file_path = {
        let guard = files.read().await;
        guard.get(id).cloned()
    };

    let file_path = match file_path {
        Some(p) if p.exists() => p,
        _ => return write_simple_response(&mut stream, "404 Not Found", "Not Found").await,
    };

    let mut range_header: Option<String> = None;
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((name, val)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("range") {
                range_header = Some(val.trim().to_string());
            }
        }
    }

    let mut file = File::open(&file_path).await?;
    let total_len = file.metadata().await?.len();
    let mime = content_type_for(&file_path);

    let (status_line, start, end, content_range_hdr) = match range_header {
        Some(rh) => match parse_range_header(&rh, total_len) {
            Some((s, e)) => (
                "206 Partial Content",
                s,
                e,
                format!("Content-Range: bytes {s}-{e}/{total_len}\r\n"),
            ),
            None => {
                let resp = format!(
                    "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{total_len}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n"
                );
                stream.write_all(resp.as_bytes()).await?;
                return Ok(());
            }
        },
        None => {
            let end = total_len.saturating_sub(1);
            ("200 OK", 0, end, String::new())
        }
    };

    let len_to_send = if total_len == 0 { 0 } else { end - start + 1 };
    let headers = format!(
        "HTTP/1.1 {status_line}\r\nContent-Type: {mime}\r\nAccept-Ranges: bytes\r\nContent-Length: {len_to_send}\r\n{content_range_hdr}Access-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(headers.as_bytes()).await?;

    if method == "HEAD" || len_to_send == 0 {
        return Ok(());
    }

    file.seek(std::io::SeekFrom::Start(start)).await?;
    let mut reader = BufReader::with_capacity(65536, file);
    let mut remaining = len_to_send;
    let mut chunk = vec![0u8; 65536];

    while remaining > 0 {
        let to_read = (remaining as usize).min(chunk.len());
        let read = reader.read(&mut chunk[..to_read]).await?;
        if read == 0 {
            break;
        }
        stream.write_all(&chunk[..read]).await?;
        remaining -= read as u64;
    }

    Ok(())
}
